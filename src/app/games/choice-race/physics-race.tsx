"use client";

import { useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import Matter from "matter-js";

type Option = { id: string; label: string; probability: number };
type Props = { options: Option[]; runId: number; onStart: () => void; onFinish: (winnerId: string) => void };

const COLORS = ["#7354e4", "#f18a45", "#2e9b77", "#e35c79", "#4187d2", "#c29428"];
const BALL_RADIUS = 7;
const DROP_MARGIN = BALL_RADIUS + 18;
const MAX_RUN_MS = 24_000;

type Sector = { option: Option; color: string; left: number; right: number };
type Spark = { x: number; y: number; dx: number; dy: number; life: number; color: string };

function createSectors(options: Option[], width: number): Sector[] {
  let cursor = 0;
  return options.map((option, index) => {
    const left = cursor;
    cursor = index === options.length - 1 ? width : cursor + option.probability * width;
    return { option, color: COLORS[index % COLORS.length], left, right: cursor };
  });
}

export default function PhysicsDrop({ options, runId, onStart, onFinish }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [dropPercent, setDropPercent] = useState(50);
  const [started, setStarted] = useState(false);
  const dropPercentRef = useRef(dropPercent);
  const callbacksRef = useRef({ onStart, onFinish });
  useEffect(() => { dropPercentRef.current = dropPercent; }, [dropPercent]);
  useEffect(() => { callbacksRef.current = { onStart, onFinish }; }, [onStart, onFinish]);

  function changeDropPercent(value: number) {
    const nextValue = Math.max(0, Math.min(100, value));
    dropPercentRef.current = nextValue;
    setDropPercent(nextValue);
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (started) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const bounds = event.currentTarget.getBoundingClientRect();
    changeDropPercent(((event.clientX - bounds.left) / bounds.width) * 100);
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (started || event.buttons === 0) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    changeDropPercent(((event.clientX - bounds.left) / bounds.width) * 100);
  }

  function startDrop() {
    if (started) return;
    setStarted(true);
    callbacksRef.current.onStart();
  }

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const W = 420;
    const compact = window.innerWidth <= 600;
    const H = compact
      ? Math.round(Math.max(340, Math.min(400, window.innerHeight * 0.54)))
      : Math.round(Math.max(400, Math.min(500, window.innerHeight * 0.56)));
    const AREA_TOP = H - 78;
    const CAPTURE_Y = AREA_TOP;
    const ROWS = compact ? 9 : 16;
    const STEP = 1000 / 60;
    const sectors = createSectors(options, W);
    const dividerWidth = 1.4;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const engine = Matter.Engine.create({
      gravity: { x: 0, y: 1, scale: 0.001 },
      enableSleeping: false,
      positionIterations: 7,
      velocityIterations: 5,
    });
    const pegs: Matter.Body[] = [];
    for (let row = 0; row < ROWS; row += 1) {
      const y = 80 + (row * (AREA_TOP - 110)) / Math.max(1, ROWS - 1);
      const spacing = 34;
      const offset = row % 2 ? spacing / 2 : 0;
      for (let x = 24 + offset; x < W / 2 - 8; x += spacing) {
        const jitteredX = x + (Math.random() - 0.5) * 5;
        for (const pegX of [jitteredX, W - jitteredX]) {
          pegs.push(Matter.Bodies.circle(pegX, y, 3.8, {
            isStatic: true,
            restitution: 0.82,
            friction: 0,
            label: "bumper",
          }));
        }
      }
    }
    const dividers = sectors.slice(0, -1).map((sector) => Matter.Bodies.rectangle(
      sector.right,
      AREA_TOP + (H - AREA_TOP) / 2,
      dividerWidth,
      H - AREA_TOP + 10,
      { isStatic: true, restitution: 0.35, friction: 0.001, label: "landing-pocket-divider" },
    ));
    const walls = [
      Matter.Bodies.rectangle(-dividerWidth / 2, H / 2, dividerWidth, H, { isStatic: true, restitution: 0.86, friction: 0.001, label: "side-wall" }),
      Matter.Bodies.rectangle(W + dividerWidth / 2, H / 2, dividerWidth, H, { isStatic: true, restitution: 0.86, friction: 0.001, label: "side-wall" }),
      Matter.Bodies.rectangle(W / 2, H + 8, W, 16, { isStatic: true, restitution: 0.35, friction: 0.001, label: "floor" }),
    ];
    Matter.Composite.add(engine.world, [...pegs, ...dividers, ...walls]);

    const startX = DROP_MARGIN + (dropPercentRef.current / 100) * (W - DROP_MARGIN * 2);
    const ball = Matter.Bodies.circle(startX, 38, BALL_RADIUS, {
      isStatic: !started,
      restitution: 0.72,
      friction: 0.008,
      frictionAir: 0.0015,
      density: 0.001,
      label: "free-marble",
    });
    if (started) Matter.Body.setVelocity(ball, { x: (Math.random() - 0.5) * 2.2, y: 0.08 });
    Matter.Composite.add(engine.world, ball);

    const trail: { x: number; y: number }[] = [];
    const sparks: Spark[] = [];
    let winnerId: string | null = null;
    let winnerColor = "#f3d985";
    let rafId = 0;
    let lastTime = performance.now();
    let elapsed = 0;
    let finished = false;
    let positionCheckAt = performance.now();
    let checkedPosition = { x: ball.position.x, y: ball.position.y };

    const sectorForX = (x: number) => {
      const index = sectors.findIndex((sector, sectorIndex) => x >= sector.left && (x < sector.right || sectorIndex === sectors.length - 1));
      return sectors[Math.max(0, index < 0 ? sectors.length - 1 : index)];
    };

    const draw = () => {
      const background = ctx.createLinearGradient(0, 0, 0, H);
      background.addColorStop(0, "#17172b");
      background.addColorStop(0.68, "#26223e");
      background.addColorStop(1, "#332d4c");
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, W, H);

      for (const peg of pegs) {
        ctx.beginPath();
        ctx.arc(peg.position.x, peg.position.y, 4.2, 0, Math.PI * 2);
        ctx.fillStyle = "#d6c8f4";
        ctx.shadowColor = "#af91ff85";
        ctx.shadowBlur = 7;
        ctx.fill();
        ctx.shadowBlur = 0;
      }

      if (trail.length > 1 && !winnerId) {
        ctx.beginPath();
        ctx.moveTo(trail[0].x, trail[0].y);
        for (const point of trail.slice(1)) ctx.lineTo(point.x, point.y);
        ctx.strokeStyle = "#f3d98575";
        ctx.lineWidth = 4;
        ctx.lineCap = "round";
        ctx.stroke();
      }

      if (!started) {
        ctx.strokeStyle = "#f3d985cc";
        ctx.setLineDash([4, 5]);
        ctx.beginPath();
        ctx.moveTo(ball.position.x, 25);
        ctx.lineTo(ball.position.x, 74);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = "#f3d985";
        ctx.font = "800 8px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("여기서 출발", ball.position.x, 18);
      }
      const landedSector = winnerId ? sectors.find((sector) => sector.option.id === winnerId) : null;
      const displayX = landedSector ? (landedSector.left + landedSector.right) / 2 : ball.position.x;
      const displayY = landedSector ? AREA_TOP + 34 : ball.position.y;
      const displayRadius = landedSector
        ? Math.max(0.2, Math.min(BALL_RADIUS, (landedSector.right - landedSector.left - 0.6) / 2))
        : BALL_RADIUS;
      ctx.beginPath();
      ctx.arc(displayX, displayY, displayRadius, 0, Math.PI * 2);
      ctx.fillStyle = winnerId ? winnerColor : "#f3d985";
      ctx.shadowColor = winnerId ? `${winnerColor}dd` : "#ffd75aaa";
      ctx.shadowBlur = 14;
      ctx.fill();
      ctx.shadowBlur = 0;
      if (displayRadius > 3) {
        ctx.beginPath();
        ctx.arc(displayX - 2, displayY - 2, 2.3, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffffdd";
        ctx.fill();
      }

      for (const sector of sectors) {
        const width = sector.right - sector.left;
        ctx.fillStyle = `${sector.color}e8`;
        ctx.fillRect(sector.left, AREA_TOP, width, H - AREA_TOP);
        ctx.strokeStyle = "#ffffffbb";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(sector.left, AREA_TOP);
        ctx.lineTo(sector.left, H);
        ctx.stroke();
        if (width >= 44) {
          ctx.textAlign = "center";
          ctx.fillStyle = "#fff";
          ctx.font = "900 9px system-ui, sans-serif";
          ctx.fillText(`${sector.option.label} · ${Math.round(sector.option.probability * 100)}%`, sector.left + width / 2, AREA_TOP + 14, width - 4);
        }
        if (winnerId === sector.option.id) {
          ctx.fillStyle = "#ffffff";
          ctx.font = "900 10px system-ui, sans-serif";
          ctx.textAlign = "center";
          ctx.fillText("여기!", (sector.left + sector.right) / 2, AREA_TOP + 38, Math.max(10, width - 3));
        }
      }
      ctx.strokeStyle = "#ffffffcc";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, AREA_TOP);
      ctx.lineTo(W, AREA_TOP);
      ctx.stroke();

      for (let index = sparks.length - 1; index >= 0; index -= 1) {
        const spark = sparks[index];
        ctx.globalAlpha = Math.max(0, Math.min(1, spark.life * 1.8));
        ctx.fillStyle = spark.color;
        ctx.beginPath();
        ctx.arc(spark.x, spark.y, 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    };

    const cleanup = () => {
      window.cancelAnimationFrame(rafId);
      Matter.Engine.clear(engine);
      Matter.Composite.clear(engine.world, false);
    };

    if (!started) {
      const previewFrame = () => {
        const x = DROP_MARGIN + (dropPercentRef.current / 100) * (W - DROP_MARGIN * 2);
        Matter.Body.setPosition(ball, { x, y: 38 });
        draw();
        rafId = window.requestAnimationFrame(previewFrame);
      };
      draw();
      rafId = window.requestAnimationFrame(previewFrame);
      return cleanup;
    }

    const frame = (now: number) => {
      const realDelta = Math.min(now - lastTime, 40);
      lastTime = now;
      elapsed += realDelta;
      const progress = Math.max(0, Math.min(1, (ball.position.y - (AREA_TOP - 150)) / 150));
      const scale = progress > 0.72 ? 0.3 : 0.58;
      Matter.Engine.update(engine, realDelta * scale);

      if (!winnerId && now - positionCheckAt >= 900) {
        const verticalDrift = Math.abs(ball.position.y - checkedPosition.y);
        if (ball.position.y < AREA_TOP - 36 && verticalDrift < 7) {
          const randomKick = (Math.random() - 0.5) * 3.2;
          Matter.Body.setPosition(ball, {
            x: Math.max(BALL_RADIUS + 2, Math.min(W - BALL_RADIUS - 2, ball.position.x + randomKick)),
            y: Math.min(AREA_TOP - 30, ball.position.y + 9),
          });
          Matter.Body.setVelocity(ball, { x: randomKick, y: 1.4 + Math.random() * 0.6 });
        }
        checkedPosition = { x: ball.position.x, y: ball.position.y };
        positionCheckAt = now;
      }

      if (!winnerId) {
        trail.push({ x: ball.position.x, y: ball.position.y });
        if (trail.length > 12) trail.shift();
        for (let index = sparks.length - 1; index >= 0; index -= 1) {
          const spark = sparks[index];
          spark.x += spark.dx;
          spark.y += spark.dy;
          spark.dy += 0.05;
          spark.life -= realDelta / 1000;
          if (spark.life <= 0) sparks.splice(index, 1);
        }

        if (ball.position.y + BALL_RADIUS >= CAPTURE_Y) {
          const landed = sectorForX(ball.position.x);
          winnerId = landed.option.id;
          winnerColor = landed.color;
          Matter.Body.setStatic(ball, true);
          Matter.Body.setPosition(ball, {
            x: (landed.left + landed.right) / 2,
            y: AREA_TOP + 34,
          });
          for (let index = 0; index < 22; index += 1) {
            const angle = (Math.PI * 2 * index) / 22;
            sparks.push({
              x: ball.position.x,
              y: AREA_TOP + 24,
              dx: Math.cos(angle) * (1 + Math.random() * 3),
              dy: Math.sin(angle) * (1 + Math.random() * 3) - 1.5,
              life: 0.7 + Math.random() * 0.4,
              color: winnerColor,
            });
          }
        }
      }

      if (!finished && (winnerId || elapsed >= MAX_RUN_MS)) {
        if (!winnerId) {
          const landed = sectorForX(ball.position.x);
          winnerId = landed.option.id;
          winnerColor = landed.color;
          Matter.Body.setStatic(ball, true);
        }
        finished = true;
        draw();
        callbacksRef.current.onFinish(winnerId);
        return;
      }
      draw();
      rafId = window.requestAnimationFrame(frame);
    };

    draw();
    rafId = window.requestAnimationFrame(frame);
    return cleanup;
  }, [options, runId, started]);

  return (
    <div className="physics-drop-game">
      <canvas
        className={`race-track-canvas ${started ? "" : "is-aiming"}`}
        ref={canvasRef}
        aria-label="구슬의 출발 위치를 정하고 바닥의 확률 영역으로 떨어뜨립니다"
        role="img"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
      />
      {!started && (
        <div className="race-drop-controls">
          <label htmlFor="drop-position">구슬 놓을 위치 <b>{Math.round(dropPercent)}%</b></label>
          <input id="drop-position" type="range" min="0" max="100" value={dropPercent} onChange={(event) => changeDropPercent(Number(event.target.value))} />
          <button className="race-primary" type="button" onClick={startDrop}>이 위치에서 구슬 떨어뜨리기 <span>↓</span></button>
          <small>구슬을 코스 위에서 좌우로 끌어도 위치를 정할 수 있어요.</small>
        </div>
      )}
    </div>
  );
}
