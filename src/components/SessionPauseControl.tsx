/**
 * SessionPauseControl — Global pause affordance for in-session exercises.
 *
 * Mounted once at the App root. Renders only when:
 *   - Current route starts with /exercise/
 *   - User is inside a Full Coaching / Guided session (lessonFlowState_resume present)
 *
 * Behavior:
 *   - Always-visible small button top-right of viewport
 *   - Tap → full-screen PauseOverlay (dim + breathing dot)
 *   - While paused: blocks all pointer/keyboard input to the exercise via
 *     a fullscreen overlay; stops any active SpeechRecognition + TTS centrally.
 *   - Resume: dismisses overlay, exercises pick up where they were.
 *   - End early: clears resume state, navigates to /today.
 *
 * No clinical logic touched. No per-game changes required. Telemetry is logged
 * via console for now; can be wired to analytics later.
 */

import { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Pause, Play, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ClinicianDashboardLink } from "@/components/ClinicianDashboardLink";
import { AboutGameLink } from '@/components/leveling/AboutGameLink';
import { useUiProfile } from '@/hooks/useUiProfile';
import { variantClass, isMinimal } from '@/lib/ui/variantClass';
import { TEXT_SCALES, getStoredTextScale, setTextScale, type TextScale } from '@/lib/textScale';
import { cn } from '@/lib/utils';
import { stopAllVoice } from '@/lib/voiceControllerStop';
import { voiceController } from '@/lib/voiceController';
import { useTextToSpeech } from '@/hooks/useTextToSpeech';
import { getPauseReorientation, type PauseReorientation } from '@/lib/pauseReorientation';

export function SessionPauseControl() {
  const location = useLocation();
  const navigate = useNavigate();
  const { profile } = useUiProfile();
  const { variant } = profile;
  const [isPaused, setIsPaused] = useState(false);
  const [resumeGuide, setResumeGuide] = useState<PauseReorientation | null>(null);
  const guideRef = useRef<PauseReorientation | null>(null);
  const pausedDurationRef = useRef(0);
  const guideGenerationRef = useRef(0);
  const { speak, stop, isSpeaking, isLoading } = useTextToSpeech();
  const pauseStartRef = useRef<number | null>(null);
  const [textScale, setTextScaleState] = useState<TextScale>(() => getStoredTextScale());

  const handleTextScale = useCallback((scale: TextScale) => {
    setTextScale(scale);
    setTextScaleState(scale);
  }, []);

  // Show on any /exercise/* route. Pause is universally useful, so we don't
  // gate on lesson resume state (which only exists mid-flow).
  const onExerciseRoute = location.pathname.startsWith('/exercise/');
  const visible = onExerciseRoute;
  const currentSlug = useMemo(() => {
    const m = location.pathname.match(/^\/exercise\/([^/?#]+)/);
    return m ? m[1] : null;
  }, [location.pathname]);

  // ── Pause side effects: stop mic + TTS centrally ────────────────
  const enterPause = useCallback(() => {
    guideGenerationRef.current += 1;
    guideRef.current = null;
    setResumeGuide(null);
    voiceController.setReorienting(false);
    pauseStartRef.current = Date.now();
    setIsPaused(true);
    console.log('[SessionPause] Paused');

    // FIRST, before anything else: tell the controller the session is held.
    // stopAllVoice() below has to report "Maya is no longer speaking" so the
    // mic lock clears on resume — but that signal is exactly what every game
    // waits on to open the mic and re-arm its stall prompts. Setting the pause
    // flag first means isMicLocked stays true and speakStream() returns
    // immediately, so releasing the speaking flag can't wake anything up.
    voiceController.setSessionPaused(true);

    // Maya is ElevenLabs audio playing through an HTML5 <audio> element, not
    // browser speech synthesis. This used to call speechSynthesis.cancel(),
    // which cannot touch that element — so the overlay came up and Maya kept
    // talking straight through the pause. stopAllVoice() aborts the in-flight
    // fetch AND stops the audio element, which is the only thing that
    // actually silences her.
    stopAllVoice();

    // We paused the audio rather than letting it end, so its 'ended' handler
    // never fires and voiceController would keep reporting isSpeaking — which
    // holds the mic lock closed after resume until a timeout eventually
    // clears it. Flip it now so resuming is clean.
    voiceController.notifySpeakingChanged(false);

    // Kept for games that may want to react to a pause. NOTE: nothing listens
    // to this today — it is not a working recogniser stop, and the comment
    // that used to claim otherwise was wrong. The actual hold is
    // voiceController.setSessionPaused above, which every game observes
    // through awaitMicSafe/isMicLocked without having to subscribe to
    // anything.
    window.dispatchEvent(new CustomEvent('session-pause'));
  }, []);

  // On resume, keep the mic locked until the patient has heard the reminder
  // and explicitly indicates readiness. No trial is submitted or restarted.
  const exitPause = useCallback(() => {
    const durMs = pauseStartRef.current ? Date.now() - pauseStartRef.current : 0;
    pausedDurationRef.current = durMs;
    pauseStartRef.current = null;
    const guide = getPauseReorientation(currentSlug, durMs);
    const generation = ++guideGenerationRef.current;
    guideRef.current = guide;
    setResumeGuide(guide);
    setIsPaused(false);
    voiceController.setReorienting(true);
    voiceController.setSessionPaused(false);
    // Once the pause flag is lifted, Maya can speak; the separate mic hold
    // prevents the recognizer hearing this reminder as a patient response.
    void speak(guide.text, { mode: 'natural' }).catch((error) => {
      if (guideGenerationRef.current === generation) {
        console.warn('[SessionPause] Reorientation audio unavailable:', error);
      }
    });
  }, [currentSlug, speak]);

  const finishReorientation = useCallback(() => {
    if (!guideRef.current) return;
    ++guideGenerationRef.current;
    stop();
    guideRef.current = null;
    setResumeGuide(null);
    voiceController.setReorienting(false);
    console.log('[SessionPause] Resumed after', Math.round(pausedDurationRef.current / 1000), 's');
    window.dispatchEvent(new CustomEvent('session-resume', {
      detail: { pausedMs: pausedDurationRef.current, reoriented: true },
    }));
  }, [stop]);

  const repeatReorientation = useCallback(() => {
    if (!guideRef.current) return;
    stop();
    void speak(guideRef.current.text, { mode: 'natural' }).catch((error) => {
      console.warn('[SessionPause] Could not replay orientation:', error);
    });
  }, [speak, stop]);

  const handleEndEarly = useCallback(() => {
    console.log('[SessionPause] User ended session from pause overlay');
    setIsPaused(false);
    ++guideGenerationRef.current;
    setResumeGuide(null);
    guideRef.current = null;
    stop();
    voiceController.setReorienting(false);
    pauseStartRef.current = null;
    // Leaving the session is also leaving the pause. Without this the flag
    // stays set on a global singleton and the NEXT exercise opens with its
    // mic held shut and Maya mute, with no overlay on screen to explain it.
    voiceController.setSessionPaused(false);
    // Clear resume state so the "Continue session" card doesn't appear later.
    try {
      localStorage.removeItem('lessonFlowState_resume');
      sessionStorage.removeItem('lessonFlowState');
    } catch {}
    navigate('/today', { replace: true });
  }, [navigate, stop]);

  // Auto-clear pause if user navigates away (route change).
  useEffect(() => {
    if (isPaused || resumeGuide) {
      ++guideGenerationRef.current;
      stop();
      setIsPaused(false);
      setResumeGuide(null);
      guideRef.current = null;
      pauseStartRef.current = null;
      voiceController.setSessionPaused(false);
      voiceController.setReorienting(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);

  // Spacebar shortcut for caregivers / desktop users.
  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => {
      // Don't hijack when typing in an input/textarea.
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.code === 'Escape' && isPaused) {
        e.preventDefault();
        exitPause();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [visible, isPaused, exitPause]);

  if (!visible) return null;

  return (
    <>
      {/* Always-visible pause button (top-right). Hidden while overlay is up. */}
      {!isPaused && !resumeGuide && (
        <button
          type="button"
          onClick={enterPause}
          aria-label="Pause session"
          className={variantClass(variant, {
            // top-[4.75rem]: exercise pages render a sticky `z-50` header
            // (h-14, taller in lesson mode with the inline progress strip)
            // with its own Home button top-right — a `top-3 z-40` button sat
            // underneath it, invisible and unclickable. Sitting fully below
            // the header box means z-40 suffices, keeping the button under
            // modal overlays (dialogs/recaps at z-50).
            base: 'fixed top-[4.75rem] right-3 z-40 h-9 w-9 rounded-full bg-background/80 backdrop-blur border border-border shadow-sm flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-background transition-colors',
            simplified: 'h-14 w-14 right-4 text-foreground border-2',
          })}
        >
          <Pause className={variantClass(variant, { base: 'w-4 h-4', simplified: 'w-6 h-6' })} />
        </button>
      )}

      {/* The held microphone stays locked until the patient chooses to proceed. */}
      {resumeGuide && (
        <div className="fixed inset-0 z-[60] bg-background/95 backdrop-blur-md flex items-center justify-center p-6" role="dialog" aria-modal="true" aria-label="Game reminder">
          <div className="max-w-md w-full text-center space-y-6">
            <div className="w-16 h-16 mx-auto rounded-full bg-primary/10 flex items-center justify-center"><Play className="w-7 h-7 text-primary" /></div>
            <h2 className="text-2xl font-semibold">Welcome back</h2>
            <p className="text-lg font-medium">{resumeGuide.name}</p>
            <p className="text-lg leading-relaxed">{resumeGuide.text}</p>
            <p className="text-sm text-muted-foreground">Your question and progress are saved. Take your time.</p>
            <div className="flex flex-col gap-3">
              <Button size="lg" className="w-full h-14 text-lg" onClick={finishReorientation}>Continue game</Button>
              <Button size="lg" className="w-full" variant="outline" onClick={repeatReorientation}>{isSpeaking || isLoading ? 'Start reminder again' : 'Hear instructions again'}</Button>
              <Button size="lg" variant="ghost" onClick={handleEndEarly}>End session early</Button>
            </div>
          </div>
        </div>
      )}

      {/* Full-screen pause overlay — blocks all input to exercise underneath. */}
      {isPaused && (
        <div
          className="fixed inset-0 z-[60] bg-background/95 backdrop-blur-md flex items-center justify-center p-6 animate-in fade-in duration-200"
          role="dialog"
          aria-label="Session paused"
        >
          <div className={variantClass(variant, {
            base: 'max-w-sm w-full text-center space-y-8',
            simplified: 'max-w-md w-full text-center space-y-10',
          })}>
            {/* Breathing dot — calm, not animated frantically */}
            <div className="relative w-20 h-20 mx-auto">
              <div className="absolute inset-0 rounded-full bg-primary/10" />
              <div className="absolute inset-2 rounded-full bg-primary/20 animate-pulse" style={{ animationDuration: '3s' }} />
              <div className="absolute inset-0 flex items-center justify-center">
                <Pause className="w-7 h-7 text-primary" />
              </div>
            </div>

            <div className="space-y-2">
              <h2 className={variantClass(variant, {
                base: 'text-2xl font-semibold text-foreground',
                simplified: 'text-3xl',
              })}>Paused</h2>
              <p className={variantClass(variant, {
                base: 'text-muted-foreground text-base',
                simplified: 'text-lg',
              })}>
                Take your time. Resume whenever you're ready.
              </p>
            </div>

            <div className="flex flex-col gap-2.5">
              <Button
                size="lg"
                onClick={exitPause}
                className={variantClass(variant, { base: 'w-full gap-2', simplified: 'h-16 text-lg' })}
              >
                <Play className="w-4 h-4" />
                Resume
              </Button>
              <Button
                size="lg"
                variant="ghost"
                onClick={handleEndEarly}
                className={variantClass(variant, {
                  base: 'w-full text-muted-foreground gap-2',
                  simplified: 'h-16 text-lg',
                })}
              >
                <X className="w-4 h-4" />
                End session early
              </Button>
            </div>

            <ClinicianDashboardLink />

            {/* Text size — the highest-value accessibility control for this
                population, surfaced where a caregiver naturally looks for
                settings mid-session. Applies instantly, persists per device. */}
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">Text size</p>
              <div className="flex justify-center gap-2">
                {(Object.keys(TEXT_SCALES) as TextScale[]).map((scale) => (
                  <button
                    key={scale}
                    type="button"
                    onClick={() => handleTextScale(scale)}
                    className={cn(
                      'px-3 py-2 rounded-lg border text-sm transition-colors',
                      textScale === scale
                        ? 'border-primary bg-primary/10 text-foreground font-medium'
                        : 'border-border text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {TEXT_SCALES[scale].label}
                  </button>
                ))}
              </div>
            </div>

            {/* Keyboard tip is desktop-oriented detail; hidden in minimal. */}
            {!isMinimal(variant) && (
              <p className="text-xs text-muted-foreground/60">
                Tip: press Esc for the game reminder
              </p>
            )}

            {currentSlug && (
              <div className="pt-1">
                <AboutGameLink
                  slug={currentSlug}
                  variant="inline"
                  label="How this supports recovery"
                  source="pause-overlay"
                />
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
