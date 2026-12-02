"use client";

import { useEffect, useRef } from "react";
import Matter from "matter-js";

type Option = { id: string; label: string; probability: number };
type Props = { options: Option[]; runId: number; onFinish: (winnerId: string) => void };

const COLORS = ["#7354e4", "#f18a45", "#2e9b77", "#e35c79", "#4187d2", "#c29428"];
const BALL_RADIUS = 7;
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

export default function PhysicsDrop({ options, runId, onFinish }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onFinishRef = useRef(onFinish);
  useEffect(() => { onFinishRef.current = onFinish; }, [onFinish]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const W = 420;
    const compact = window.innerWidth <= 600;
    const H = compact ? Math.round(Math.max(520, Math.min(660, window.innerHeight * 0.86))) : 820;
    const AREA_TOP = H - 86;
    const CAPTURE_Y = AREA_TOP;
    const ROWS = compact ? 20 : 30;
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
      const spacing = 29;
      const offset = row % 2 ? spacing / 2 : 0;
      for (let x = 15 + offset; x < W - 10; x += spacing) {
        pegs.push(Matter.Bodies.circle(x + (Math.random() - 0.5) * 5, y, 4.2, {
          isStatic: true,
          restitution: 0.78,
          friction: 0,
          label: "bumper",
        }));
      }
    }
    const dividers = sectors.slice(0, -1).map((sector) => Matter.Bodies.rectangle(
      sector.right,
      AREA_TOP + (H - AREA_TOP) / 2,
      dividerWidth,
      H - AREA_TOP + 10,
      { isStatic: true, label: "landing-pocket-divider" },
    ));
    const walls = [
      Matter.Bodies.rectangle(-dividerWidth / 2, H / 2, dividerWidth, H, { isStatic: true, label: "side-wall" }),
      Matter.Bodies.rectangle(W + dividerWidth / 2, H / 2, dividerWidth, H, { isStatic: true, label: "side-wall" }),
      Matter.Bodies.rectangle(W / 2, H + 8, W, 16, { isStatic: true, label: "floor" }),
    ];
    Matter.Composite.add(engine.world, [...pegs, ...dividers, ...walls]);

    const startX = BALL_RADIUS + Math.random() * (W - BALL_RADIUS * 2);
    const ball = Matter.Bodies.circle(startX, 38, BALL_RADIUS, {
      restitution: 0.72,
      friction: 0.008,
      frictionAir: 0.0015,
      density: 0.001,
      label: "free-marble",
    });
    Matter.Body.setVelocity(ball, { x: (Math.random() - 0.5) * 2.2, y: 0.08 });
    Matter.Composite.add(engine.world, ball);

    const trail: { x: number; y: number }[] = [];
    const sparks: Spark[] = [];
    let winnerId: string | null = null;
    let winnerColor = "#f3d985";
    let rafId = 0;
    let lastTime = performance.now();
    let elapsed = 0;
    let finished = false;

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

      const landedSector = winnerId ? sectors.find((sector) => sector.option.id === winnerId) : null;
      const displayX = landedSector ? (landedSector.left + landedSector.right) / 2 : ball.position.x;
      const displayY = landedSector ? AREA_TOP + 34 : ball.position.y;
      const displayRadius = landedSector
        ? Math.max(1.2, Math.min(BALL_RADIUS, (landedSector.right - landedSector.left) * 0.42))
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

    const frame = (now: number) => {
      const realDelta = Math.min(now - lastTime, 40);
      lastTime = now;
      elapsed += realDelta;
      const progress = Math.max(0, Math.min(1, (ball.position.y - (AREA_TOP - 160)) / 160));
      const scale = progress > 0.65 ? 0.22 : 0.42;
      Matter.Engine.update(engine, realDelta * scale);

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
        onFinishRef.current(winnerId);
        return;
      }
      draw();
      rafId = window.requestAnimationFrame(frame);
    };

    draw();
    rafId = window.requestAnimationFrame(frame);
    return () => {
      window.cancelAnimationFrame(rafId);
      Matter.Engine.clear(engine);
      Matter.Composite.clear(engine.world, false);
    };
  }, [options, runId]);

  return <canvas className="race-track-canvas" ref={canvasRef} aria-label="구슬 하나가 물리 코스를 지나 확률 크기별 포켓 중 하나에 떨어집니다" role="img" />;
}
