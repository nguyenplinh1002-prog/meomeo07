import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getCore1ARuntimeSpec } from '../data/core1aTuning';
import type { ActionResponse } from '../shared/rules/actionTypes';
import type { ExecutionRank, TrainingVenueEntry } from '../shared/rules/configTypes';
import {
  advanceCore1AState,
  calculateCore1AScore,
  createInitialCore1AState,
  evaluateCore1AZoneCenter,
  getCore1AZoneBounds,
  type Core1AScoreSummary,
  type Core1AState,
} from '../shared/rules/core1aRules';
import { getExecutionRank } from '../shared/rules/progressionRules';

export type Core1APhase = 'ready' | 'playing' | 'paused' | 'submitting' | 'result';

interface VocalHoldMiniGameProps {
  venue: TrainingVenueEntry;
  skillName: string;
  isActiveTab: boolean;
  onSubmitScore: (scorePercent: number) => Promise<ActionResponse | null>;
  onClose: () => void;
}

interface LiveReadout {
  remainingSeconds: number;
  scorePercent: number;
  rank: ExecutionRank;
  inZone: boolean;
}

const PALETTE = {
  bgTop: '#faf8f5',
  bgBottom: '#f4ece1',
  gridLine: 'rgba(217, 205, 188, 0.72)',
  trackFill: '#e5dacb',
  trackBorder: '#d9cdbc',
  waveFillIdle: 'rgba(138, 178, 196, 0.22)',
  waveFillHit: 'rgba(54, 105, 128, 0.28)',
  waveStrokeIdle: 'rgba(138, 178, 196, 0.78)',
  waveStrokeHit: 'rgba(54, 105, 128, 0.92)',
  waveCenterLine: 'rgba(54, 105, 128, 0.38)',
  zoneFillIdle: 'rgba(138, 178, 196, 0.48)',
  zoneFillHit: 'rgba(54, 105, 128, 0.36)',
  zoneBorderIdle: '#8ab2c4',
  zoneBorderHit: '#366980',
  cursorFillHit: '#366980',
  cursorFillMiss: '#a85a64',
  cursorRing: '#faf8f5',
  cursorHaloHit: 'rgba(54, 105, 128, 0.22)',
  cursorHaloMiss: 'rgba(168, 90, 100, 0.22)',
  labelInk: '#685f57',
};

function formatSignedNumber(value: number): string {
  if (value > 0) return `+${value}`;
  return `${value}`;
}

export function VocalHoldMiniGame({
  venue,
  skillName,
  isActiveTab,
  onSubmitScore,
  onClose,
}: VocalHoldMiniGameProps) {
  const spec = useMemo(() => getCore1ARuntimeSpec(), []);
  const [phase, setPhase] = useState<Core1APhase>('ready');
  const [pauseReason, setPauseReason] = useState<string>(
    'Bạn đã tạm dừng buổi tập.',
  );
  const [isHoldingVisual, setIsHoldingVisual] = useState(false);
  const [liveReadout, setLiveReadout] = useState<LiveReadout>({
    remainingSeconds: spec.durationSeconds,
    scorePercent: 0,
    rank: 'C',
    inZone: true,
  });
  const [finalScore, setFinalScore] = useState<Core1AScoreSummary | null>(null);
  const [serverResponse, setServerResponse] = useState<ActionResponse | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const phaseRef = useRef<Core1APhase>(phase);
  const simStateRef = useRef<Core1AState>(createInitialCore1AState(spec, 0));
  const pointerHoldingRef = useRef(false);
  const keyHoldingRef = useRef(false);
  const activePointerIdRef = useRef<number | null>(null);
  const lastFrameTimeRef = useRef<number | null>(null);
  const lastHudSyncMsRef = useRef<number>(0);
  const rafIdRef = useRef<number | null>(null);

  const isHoldingNow = useCallback(
    () => pointerHoldingRef.current || keyHoldingRef.current,
    [],
  );

  const syncHoldingVisual = useCallback(() => {
    const next = pointerHoldingRef.current || keyHoldingRef.current;
    setIsHoldingVisual((prev) => (prev === next ? prev : next));
  }, []);

  const releaseAllInputs = useCallback(() => {
    pointerHoldingRef.current = false;
    keyHoldingRef.current = false;
    activePointerIdRef.current = null;
    setIsHoldingVisual(false);
  }, []);

  // Keep phaseRef synced and mirror state on body dataset for testability (no visible debug UI)
  useEffect(() => {
    phaseRef.current = phase;
    document.body.dataset.core1aState = phase;
    return () => {
      delete document.body.dataset.core1aState;
    };
  }, [phase]);

  const drawMeter = useCallback(
    (state: Core1AState, holding: boolean) => {
      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (!canvas || !container) return;

      const width = container.clientWidth;
      const height = container.clientHeight;
      if (width <= 0 || height <= 0) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const pixelW = Math.round(width * dpr);
      const pixelH = Math.round(height * dpr);
      if (canvas.width !== pixelW || canvas.height !== pixelH) {
        canvas.width = pixelW;
        canvas.height = pixelH;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.save();
      ctx.scale(dpr, dpr);

      // 1. Studio paper backdrop
      const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
      bgGrad.addColorStop(0, PALETTE.bgTop);
      bgGrad.addColorStop(1, PALETTE.bgBottom);
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      const padTop = 32;
      const padBottom = 16;
      const padRight = 14;
      const usableH = Math.max(40, height - padTop - padBottom);
      const valueToY = (v: number) => padTop + (1 - v) * usableH;

      // 2. Soft horizontal acoustic pitch guides
      ctx.save();
      ctx.strokeStyle = PALETTE.gridLine;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 5]);
      for (let i = 0; i <= 4; i++) {
        const y = valueToY(i / 4);
        ctx.beginPath();
        ctx.moveTo(12, y);
        ctx.lineTo(width - padRight, y);
        ctx.stroke();
      }
      ctx.restore();

      const playheadX = Math.round(width * 0.28);
      const rightEdgeX = width - padRight;
      const previewSpanPx = Math.max(40, rightEdgeX - playheadX);
      const previewSeconds = spec.motion.wavePreviewSeconds;
      const secondsPerPx = previewSeconds / previewSpanPx;

      // 3. Smooth scrolling acoustic melody wave band (trailing + upcoming preview)
      const startX = 12;
      const sampleStepPx = 4;
      const upperPoints: Array<{ x: number; y: number }> = [];
      const lowerPoints: Array<{ x: number; y: number }> = [];
      const centerPoints: Array<{ x: number; y: number }> = [];

      for (let x = startX; x <= rightEdgeX; x += sampleStepPx) {
        const dtFromPlayhead = (x - playheadX) * secondsPerPx;
        const sampleTime = state.elapsedSeconds + dtFromPlayhead;
        if (sampleTime < 0 || sampleTime > spec.durationSeconds + 0.05) {
          continue;
        }
        const center = evaluateCore1AZoneCenter(
          Math.min(spec.durationSeconds, sampleTime),
          spec.zoneWidthPct,
          spec.motion,
          state.phaseOffset,
        );
        const bounds = getCore1AZoneBounds(center, spec.zoneWidthPct);
        upperPoints.push({ x, y: valueToY(bounds.max) });
        lowerPoints.push({ x, y: valueToY(bounds.min) });
        centerPoints.push({ x, y: valueToY(center) });
      }

      if (upperPoints.length >= 2) {
        // Fill wave ribbon
        ctx.beginPath();
        ctx.moveTo(upperPoints[0].x, upperPoints[0].y);
        for (let i = 1; i < upperPoints.length; i++) {
          ctx.lineTo(upperPoints[i].x, upperPoints[i].y);
        }
        for (let i = lowerPoints.length - 1; i >= 0; i--) {
          ctx.lineTo(lowerPoints[i].x, lowerPoints[i].y);
        }
        ctx.closePath();
        ctx.fillStyle = state.inZone ? PALETTE.waveFillHit : PALETTE.waveFillIdle;
        ctx.fill();

        // Upper & lower wave borders
        ctx.strokeStyle = state.inZone
          ? PALETTE.waveStrokeHit
          : PALETTE.waveStrokeIdle;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(upperPoints[0].x, upperPoints[0].y);
        for (let i = 1; i < upperPoints.length; i++) {
          ctx.lineTo(upperPoints[i].x, upperPoints[i].y);
        }
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(lowerPoints[0].x, lowerPoints[0].y);
        for (let i = 1; i < lowerPoints.length; i++) {
          ctx.lineTo(lowerPoints[i].x, lowerPoints[i].y);
        }
        ctx.stroke();

        // Delicate acoustic center melody line
        ctx.save();
        ctx.strokeStyle = PALETTE.waveCenterLine;
        ctx.lineWidth = 1.25;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(centerPoints[0].x, centerPoints[0].y);
        for (let i = 1; i < centerPoints.length; i++) {
          ctx.lineTo(centerPoints[i].x, centerPoints[i].y);
        }
        ctx.stroke();
        ctx.restore();
      }

      // 4. Vertical pitch track rail at playheadX
      const trackWidth = 18;
      const trackX = playheadX - trackWidth / 2;
      ctx.fillStyle = PALETTE.trackFill;
      ctx.strokeStyle = PALETTE.trackBorder;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(trackX, padTop, trackWidth, usableH, 9);
      ctx.fill();
      ctx.stroke();

      // 5. Bright 28% target zone highlighted directly on the vertical pitch track
      const zoneTopY = valueToY(state.zoneMax);
      const zoneBottomY = valueToY(state.zoneMin);
      const zoneHeightPx = Math.max(8, zoneBottomY - zoneTopY);

      ctx.save();
      ctx.fillStyle = state.inZone ? PALETTE.zoneFillHit : PALETTE.zoneFillIdle;
      ctx.strokeStyle = state.inZone
        ? PALETTE.zoneBorderHit
        : PALETTE.zoneBorderIdle;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(trackX - 5, zoneTopY, trackWidth + 10, zoneHeightPx, 10);
      ctx.fill();
      ctx.stroke();

      // Subtle inner sheen line inside the bright zone
      ctx.fillStyle = 'rgba(250, 248, 245, 0.52)';
      ctx.fillRect(trackX - 1, zoneTopY + 4, 3, Math.max(4, zoneHeightPx - 8));
      ctx.restore();

      // 6. Pitch cursor needle + tactile circle
      const cursorPxY = valueToY(state.cursorY);
      const cursorRadius = 11;

      // Soft halo around cursor
      ctx.beginPath();
      ctx.arc(playheadX, cursorPxY, cursorRadius + (holding ? 8 : 5), 0, Math.PI * 2);
      ctx.fillStyle = state.inZone
        ? PALETTE.cursorHaloHit
        : PALETTE.cursorHaloMiss;
      ctx.fill();

      // Horizontal pitch needle ticks
      ctx.strokeStyle = state.inZone
        ? PALETTE.cursorFillHit
        : PALETTE.cursorFillMiss;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(playheadX - 20, cursorPxY);
      ctx.lineTo(playheadX - cursorRadius - 2, cursorPxY);
      ctx.moveTo(playheadX + cursorRadius + 2, cursorPxY);
      ctx.lineTo(playheadX + 20, cursorPxY);
      ctx.stroke();

      // Cursor body
      ctx.beginPath();
      ctx.arc(playheadX, cursorPxY, cursorRadius, 0, Math.PI * 2);
      ctx.fillStyle = state.inZone
        ? PALETTE.cursorFillHit
        : PALETTE.cursorFillMiss;
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = PALETTE.cursorRing;
      ctx.stroke();

      // Direction chevron inside cursor (up when holding, down when released)
      ctx.strokeStyle = PALETTE.cursorRing;
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      if (holding) {
        ctx.moveTo(playheadX - 4, cursorPxY + 2);
        ctx.lineTo(playheadX, cursorPxY - 2.5);
        ctx.lineTo(playheadX + 4, cursorPxY + 2);
      } else {
        ctx.moveTo(playheadX - 4, cursorPxY - 2);
        ctx.lineTo(playheadX, cursorPxY + 2.5);
        ctx.lineTo(playheadX + 4, cursorPxY - 2);
      }
      ctx.stroke();

      ctx.restore();
    },
    [spec],
  );

  // Redraw meter whenever canvas resizes or phase settles
  useEffect(() => {
    drawMeter(simStateRef.current, isHoldingNow());
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      drawMeter(simStateRef.current, isHoldingNow());
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [drawMeter, isHoldingNow, phase]);

  const submitScoreToServer = useCallback(
    async (summary: Core1AScoreSummary) => {
      setPhase('submitting');
      setServerResponse(null);
      const response = await onSubmitScore(summary.scorePercent);
      setServerResponse(response);
      setPhase('result');
    },
    [onSubmitScore],
  );

  const startNewRun = useCallback(() => {
    // Blur focused start button so Space immediately controls breath instead of re-clicking button
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    releaseAllInputs();
    // Slight random starting wave phase (0..2π) keeps each practice run fresh while preserving identical difficulty
    const randomPhase = Math.random() * Math.PI * 2;
    const initial = createInitialCore1AState(spec, randomPhase);
    simStateRef.current = initial;
    lastFrameTimeRef.current = null;
    lastHudSyncMsRef.current = 0;
    setFinalScore(null);
    setServerResponse(null);
    setLiveReadout({
      remainingSeconds: spec.durationSeconds,
      scorePercent: 0,
      rank: 'C',
      inZone: initial.inZone,
    });
    setPhase('playing');
    drawMeter(initial, false);
  }, [drawMeter, releaseAllInputs, spec]);

  const pauseRun = useCallback(
    (reason: string) => {
      if (phaseRef.current !== 'playing') return;
      releaseAllInputs();
      lastFrameTimeRef.current = null;
      setPauseReason(reason);
      setPhase('paused');
    },
    [releaseAllInputs],
  );

  const resumeRun = useCallback(() => {
    if (phaseRef.current !== 'paused') return;
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    releaseAllInputs();
    lastFrameTimeRef.current = null;
    setPhase('playing');
  }, [releaseAllInputs]);

  // Auto-pause when switching browser tab (visibilitychange)
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.hidden && phaseRef.current === 'playing') {
        pauseRun('Bạn vừa chuyển sang tab khác.');
      }
    };
    const handleWindowBlur = () => {
      // Never leave a stuck key or pointer if browser window loses focus
      releaseAllInputs();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, [pauseRun, releaseAllInputs]);

  // Auto-pause when switching to another in-app bottom tab
  useEffect(() => {
    if (!isActiveTab && phaseRef.current === 'playing') {
      pauseRun('Bạn vừa chuyển sang tab khác.');
    }
  }, [isActiveTab, pauseRun]);

  // Spacebar keyboard hold support (plus Space/Enter to start on ready screen)
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.code !== 'Space') return;
      if (phaseRef.current === 'playing') {
        event.preventDefault();
        if (!event.repeat) {
          keyHoldingRef.current = true;
          syncHoldingVisual();
        }
      } else if (phaseRef.current === 'ready' && !event.repeat) {
        event.preventDefault();
        startNewRun();
      }
    };

    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.code !== 'Space') return;
      if (keyHoldingRef.current) {
        event.preventDefault();
        keyHoldingRef.current = false;
        syncHoldingVisual();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [startNewRun, syncHoldingVisual]);

  // Real-time simulation loop (strictly driven by elapsed ms, independent of FPS)
  useEffect(() => {
    if (phase !== 'playing') {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      return;
    }

    let cancelled = false;
    lastFrameTimeRef.current = performance.now();

    const tick = (nowMs: number) => {
      if (cancelled || phaseRef.current !== 'playing') return;

      const prevMs = lastFrameTimeRef.current ?? nowMs;
      lastFrameTimeRef.current = nowMs;
      const deltaSeconds = Math.max(0, (nowMs - prevMs) / 1000);
      const holding = isHoldingNow();

      const nextState = advanceCore1AState(
        simStateRef.current,
        deltaSeconds,
        holding,
        spec,
      );
      simStateRef.current = nextState;
      drawMeter(nextState, holding);

      // Throttle React text readout updates (~12Hz) while canvas renders smoothly at native refresh
      if (nowMs - lastHudSyncMsRef.current >= 80 || nextState.finished) {
        lastHudSyncMsRef.current = nowMs;
        const remainingSeconds = Math.max(
          0,
          spec.durationSeconds - nextState.elapsedSeconds,
        );
        // Live P shows accumulated score toward full 15s (exact formula P = inZone / 15 * 100)
        const liveScore = calculateCore1AScore(nextState, spec.durationSeconds);
        setLiveReadout({
          remainingSeconds,
          scorePercent: liveScore.scorePercent,
          rank: getExecutionRank(liveScore.scorePercent),
          inZone: nextState.inZone,
        });
      }

      if (nextState.finished) {
        releaseAllInputs();
        const summary = calculateCore1AScore(nextState, spec.durationSeconds);
        setFinalScore(summary);
        void submitScoreToServer(summary);
        return;
      }

      rafIdRef.current = requestAnimationFrame(tick);
    };

    rafIdRef.current = requestAnimationFrame(tick);

    return () => {
      cancelled = true;
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [drawMeter, isHoldingNow, phase, releaseAllInputs, spec, submitScoreToServer]);

  const progressRatio = Math.min(
    1,
    Math.max(
      0,
      (spec.durationSeconds - liveReadout.remainingSeconds) / spec.durationSeconds,
    ),
  );

  return (
    <section
      data-testid="core1a-minigame"
      data-phase={phase}
      className="h-full w-full flex flex-col justify-between gap-2.5 bg-pearl px-4 py-3 select-none"
    >
      {/* TOP HALF: Acoustic sound-wave pitch meter */}
      <div className="flex-[1.12] min-h-[240px] flex flex-col gap-2">
        {/* Compact studio telemetry bar */}
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h1 className="font-display text-[17px] font-semibold leading-tight text-ink truncate">
              {spec.name} · {skillName}
            </h1>
            <p className="text-[11px] text-ink-soft truncate">{venue.name}</p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="text-right tabular-nums">
              <div
                data-testid="core1a-timer"
                className="text-[15px] font-bold leading-tight text-ink"
              >
                {liveReadout.remainingSeconds.toFixed(1)}s
              </div>
              <div
                data-testid="core1a-live-score"
                className="text-[11px] font-medium text-sea-deep"
              >
                P {liveReadout.scorePercent.toFixed(1)}% · Hạng {liveReadout.rank}
              </div>
            </div>

            {phase === 'playing' ? (
              <button
                type="button"
                data-testid="core1a-pause-btn"
                onClick={() => pauseRun('Bạn đã tạm dừng buổi tập.')}
                className="min-h-[44px] min-w-[44px] rounded-xl border border-beige-border bg-cream px-2.5 text-[12px] font-semibold text-ink cursor-pointer transition-colors hover:bg-beige/60 focus-visible:outline-2 focus-visible:outline-sea-deep"
              >
                Tạm dừng
              </button>
            ) : null}
          </div>
        </div>

        {/* Canvas sound-wave pitch meter */}
        <div
          ref={containerRef}
          className="relative flex-1 min-h-[175px] w-full rounded-2xl border border-beige-border bg-cream/65 overflow-hidden"
        >
          <canvas
            ref={canvasRef}
            data-testid="core1a-canvas"
            className="block w-full h-full"
          />

          {/* Non-hue-only live pitch status label */}
          <div className="pointer-events-none absolute top-2 left-2.5 right-2.5 flex items-center justify-between text-[11px] font-semibold">
            <span
              data-testid="core1a-zone-status"
              className={
                phase === 'playing'
                  ? liveReadout.inZone
                    ? 'text-sea-deep'
                    : 'text-blush-deep'
                  : 'text-ink-soft'
              }
            >
              {phase === 'ready'
                ? 'Sẵn sàng · Vùng sáng 28%'
                : phase === 'paused'
                  ? 'Đã tạm dừng'
                  : phase === 'submitting'
                    ? 'Hết giờ · Đang gửi điểm'
                    : phase === 'result'
                      ? 'Hoàn thành 15 giây'
                      : liveReadout.inZone
                        ? '● Đang bám sát vùng sáng'
                        : '○ Lệch khỏi vùng sáng'}
            </span>
            <span className="text-ink-muted tabular-nums">
              {Math.round(spec.zoneWidthPct * 100)}%
            </span>
          </div>

          {/* Slim bottom progress rail */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1 bg-beige/70">
            <div
              className="h-full bg-sea-deep transition-[width] duration-75"
              style={{ width: `${Math.round(progressRatio * 100)}%` }}
            />
          </div>
        </div>
      </div>

      {/* MIDDLE: Exact instruction copy */}
      <p
        data-testid="core1a-instruction"
        className="text-center text-[12.5px] leading-snug font-medium text-ink px-1"
      >
        Nhấn giữ nút [Giữ Hơi] để con trỏ cao độ bám sát vùng sáng!
      </p>

      {/* BOTTOM HALF: Single large thumb control or phase controls */}
      <div className="flex-1 min-h-[190px] flex flex-col justify-center">
        {phase === 'ready' ? (
          <div className="flex flex-col gap-2.5 rounded-2xl border border-beige-border bg-cream/70 p-4">
            <p className="text-center text-[12px] text-ink-soft tabular-nums">
              {spec.durationSeconds} giây · −{venue.ap} AP ·{' '}
              {venue.cashCost > 0 ? `−${venue.cashCost} Cash` : '0 Cash'} · +
              {venue.baseStress} Stress
            </p>
            <button
              type="button"
              data-start="true"
              data-testid="core1a-start-btn"
              onClick={startNewRun}
              className="w-full min-h-[54px] rounded-xl bg-sea-deep px-4 py-3 text-[15px] font-semibold text-pearl cursor-pointer transition-opacity hover:opacity-95 focus-visible:outline-2 focus-visible:outline-sea-deep"
            >
              Bắt đầu Giữ Hơi
            </button>
            <button
              type="button"
              data-testid="core1a-back-btn"
              onClick={onClose}
              className="w-full min-h-[44px] rounded-xl border border-beige-border bg-pearl px-4 py-2 text-[13px] font-medium text-ink-soft cursor-pointer transition-colors hover:bg-beige/40 focus-visible:outline-2 focus-visible:outline-sea-deep"
            >
              Quay lại Hoạt động
            </button>
          </div>
        ) : null}

        {phase === 'playing' ? (
          <button
            type="button"
            data-testid="core1a-hold-btn"
            aria-pressed={isHoldingVisual}
            onPointerDown={(e) => {
              e.preventDefault();
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // Ignore if synthetic pointer event cannot be captured
              }
              activePointerIdRef.current = e.pointerId;
              pointerHoldingRef.current = true;
              syncHoldingVisual();
            }}
            onPointerUp={(e) => {
              if (
                activePointerIdRef.current === null ||
                activePointerIdRef.current === e.pointerId
              ) {
                activePointerIdRef.current = null;
                pointerHoldingRef.current = false;
                syncHoldingVisual();
              }
            }}
            onPointerCancel={() => {
              activePointerIdRef.current = null;
              pointerHoldingRef.current = false;
              syncHoldingVisual();
            }}
            onLostPointerCapture={() => {
              activePointerIdRef.current = null;
              pointerHoldingRef.current = false;
              syncHoldingVisual();
            }}
            onContextMenu={(e) => e.preventDefault()}
            className={`w-full flex-1 min-h-[148px] rounded-2xl border-2 px-5 py-4 flex flex-col items-center justify-center gap-1.5 touch-none select-none cursor-pointer transition-transform duration-75 focus-visible:outline-2 focus-visible:outline-sea-deep ${
              isHoldingVisual
                ? 'translate-y-[2px] border-sea-deep bg-sea-deep text-pearl shadow-inner'
                : 'border-sea bg-sea-soft text-sea-deep shadow-[0_6px_0_0_rgba(54,105,128,0.22)]'
            }`}
          >
            <span className="font-display text-[22px] font-semibold tracking-tight">
              Giữ Hơi
            </span>
            <span className="text-[12.5px] font-medium opacity-90">
              {isHoldingVisual
                ? 'Đang giữ hơi ↑ (đẩy cao độ lên)'
                : 'Nhấn giữ để lên ↑ · Thả để xuống ↓'}
            </span>
            <span className="text-[11px] opacity-75">
              Một ngón tay hoặc giữ phím Space
            </span>
          </button>
        ) : null}

        {phase === 'paused' ? (
          <div
            data-testid="core1a-paused-panel"
            className="flex flex-col gap-2.5 rounded-2xl border border-beige-border bg-cream/85 p-4 text-center"
          >
            <p className="text-[15px] font-semibold text-ink">Đã tạm dừng</p>
            <p className="text-[12.5px] text-ink-soft">{pauseReason}</p>
            <button
              type="button"
              data-testid="core1a-resume-btn"
              onClick={resumeRun}
              className="w-full min-h-[50px] rounded-xl bg-sea-deep px-4 py-2.5 text-[14px] font-semibold text-pearl cursor-pointer transition-opacity hover:opacity-95 focus-visible:outline-2 focus-visible:outline-sea-deep"
            >
              Tiếp tục
            </button>
            <button
              type="button"
              data-testid="core1a-quit-btn"
              onClick={onClose}
              className="w-full min-h-[44px] rounded-xl border border-beige-border bg-pearl px-4 py-2 text-[13px] font-medium text-blush-deep cursor-pointer transition-colors hover:bg-blush-soft/50 focus-visible:outline-2 focus-visible:outline-blush-deep"
            >
              Thoát buổi tập (không trừ AP)
            </button>
          </div>
        ) : null}

        {phase === 'submitting' ? (
          <div
            data-testid="core1a-submitting-panel"
            className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-beige-border bg-cream/80 p-5 text-center"
          >
            <p className="text-[15px] font-semibold text-ink tabular-nums">
              Điểm bám sát: P = {(finalScore?.scorePercent ?? 0).toFixed(1)}%
            </p>
            <p className="text-[12.5px] text-ink-soft">
              Đang gửi kết quả lên máy chủ để tính thưởng...
            </p>
          </div>
        ) : null}

        {phase === 'result' ? (
          <div
            data-testid="core1a-result-panel"
            className="flex flex-col gap-2.5 rounded-2xl border border-beige-border bg-cream/85 p-4"
          >
            {serverResponse && serverResponse.ok ? (
              <>
                <div className="flex items-baseline justify-between gap-2">
                  <p className="font-display text-[17px] font-semibold text-ink">
                    Kết quả: Hạng {serverResponse.outcome.rank ?? finalScore?.rank}
                  </p>
                  <span className="text-[13px] font-semibold text-sea-deep tabular-nums">
                    P = {(finalScore?.scorePercent ?? 0).toFixed(1)}%
                  </span>
                </div>

                <div
                  data-testid="core1a-server-rewards"
                  className="grid grid-cols-2 gap-2 rounded-xl border border-beige-border bg-pearl px-3 py-2.5 text-[12.5px] tabular-nums"
                >
                  <div>
                    <span className="text-ink-soft">{skillName}: </span>
                    <strong className="text-sea-deep">
                      +{serverResponse.outcome.skillGain ?? 0}
                    </strong>
                  </div>
                  <div>
                    <span className="text-ink-soft">AP: </span>
                    <strong className="text-ink">
                      {formatSignedNumber(serverResponse.outcome.apDelta)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-ink-soft">Cash: </span>
                    <strong className="text-ink">
                      {formatSignedNumber(serverResponse.outcome.cashDelta)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-ink-soft">Stress: </span>
                    <strong className="text-blush-deep">
                      {formatSignedNumber(serverResponse.outcome.stressDelta)}
                    </strong>
                  </div>
                </div>

                <p className="text-[12px] leading-snug text-ink-soft">
                  {serverResponse.outcome.message}
                </p>

                <button
                  type="button"
                  data-testid="core1a-done-btn"
                  onClick={onClose}
                  className="w-full min-h-[48px] rounded-xl bg-sea-deep px-4 py-2.5 text-[14px] font-semibold text-pearl cursor-pointer transition-opacity hover:opacity-95 focus-visible:outline-2 focus-visible:outline-sea-deep"
                >
                  Hoàn tất · Về Hoạt động
                </button>
              </>
            ) : (
              <>
                <p className="text-[14px] font-semibold text-blush-deep">
                  Chưa nhận được phản hồi thưởng
                </p>
                <p className="text-[12.5px] leading-snug text-ink-soft">
                  {serverResponse && !serverResponse.ok
                    ? serverResponse.reason
                    : 'Mất kết nối mạng. Bấm gửi lại để giữ đúng điểm P vừa đạt.'}
                </p>
                <div className="flex gap-2">
                  {finalScore ? (
                    <button
                      type="button"
                      data-testid="core1a-retry-btn"
                      onClick={() => void submitScoreToServer(finalScore)}
                      className="flex-1 min-h-[46px] rounded-xl bg-sea-deep px-3 py-2 text-[13px] font-semibold text-pearl cursor-pointer"
                    >
                      Thử gửi lại
                    </button>
                  ) : null}
                  <button
                    type="button"
                    data-testid="core1a-close-error-btn"
                    onClick={onClose}
                    className="min-h-[46px] rounded-xl border border-beige-border bg-pearl px-4 py-2 text-[13px] font-medium text-ink-soft cursor-pointer"
                  >
                    Đóng
                  </button>
                </div>
              </>
            )}
          </div>
        ) : null}
      </div>
    </section>
  );
}
