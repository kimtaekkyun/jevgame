"use client";

import { useEffect, useRef } from "react";
import Matter from "matter-js";

type Runner = { id: string; label: string; probability: number };
export type RaceProgress = {
  launched: number;
  settled: number;
  elapsedMs: number;
  counts: Record<string, number>;
};

type Props = {
  runners: Runner[];
  runId: number;
  onProgress: (progress: RaceProgress) => void;
  onFinish: (order: string[], counts: Record<string, number>) => void;
};

export const TOTAL_MARBLES = 100;
const COLORS = ["#7354e4", "#f18a45", "#2e9b77", "#e35c79", "#4187d2", "#c29428"];
const MAX_RACE_MS = 27_000;
const RELEASE_INTERVAL_MS = 175;
const BASE_RADIUS = 5;

type Sector = { runner: Runner; color: string; left: number; right: number };
type ActiveMarble = { runner: Runner; body: Matter.Body; color: string; radius: number; trail: { x: number; y: number }[] };
type PocketMarble = { runner: Runner; color: string; sectorIndex: number };
type Particle = { x: number; y: number; vx: number; vy: number; life: number; color: string };

function buildSectors(runners: Runner[], width: number): Sector[] {
  let cursor = 0;
  return runners.map((runner, index) => {
    const left = cursor;
    cursor = index === runners.length - 1 ? width : cursor + runner.probability * width;
    return { runner, color: COLORS[index % COLORS.length], left, right: cursor };
  });
}

export default function PhysicsRace({ runners, runId, onProgress, onFinish }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const callbacksRef = useRef({ onProgress, onFinish });
  useEffect(() => { callbacksRef.current = { onProgress, onFinish }; }, [onProgress, onFinish]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    const WIDTH = 420;
    const compact = window.innerWidth <= 600;
    const HEIGHT = compact ? Math.round(Math.max(380, Math.min(450, window.innerHeight * 0.54))) : 660;
    const SCORE_LINE = HEIGHT - 72;
    const START_Y = 48;
    const PEG_ROWS = compact ? 8 : 13;
    const STEP_MS = 1000 / 60;
    const engine = Matter.Engine.create({
      gravity: { x: 0, y: 1, scale: 0.001 },
      enableSleeping: false,
      positionIterations: 6,
      velocityIterations: 4,
    });
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = WIDTH * dpr;
    canvas.height = HEIGHT * dpr;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);

    const sectors = buildSectors(runners, WIDTH);
    const minSectorWidth = Math.min(...sectors.map((sector) => sector.right - sector.left).filter((width) => width > 0), WIDTH);
    const WALL_THICKNESS = Math.min(1.6, Math.max(0.08, minSectorWidth * 0.1));
    const dividerXs = [...new Set(sectors.slice(0, -1).map((sector) => sector.right).filter((x) => x > 0 && x < WIDTH))];
    const dividers = dividerXs.map((x) => Matter.Bodies.rectangle(
      x,
      SCORE_LINE / 2,
      WALL_THICKNESS,
      SCORE_LINE,
      { isStatic: true, label: "choice-area-divider" },
    ));
    const sideWalls = [
      Matter.Bodies.rectangle(-WALL_THICKNESS / 2, HEIGHT / 2, WALL_THICKNESS, HEIGHT, { isStatic: true, label: "side-wall" }),
      Matter.Bodies.rectangle(WIDTH + WALL_THICKNESS / 2, HEIGHT / 2, WALL_THICKNESS, HEIGHT, { isStatic: true, label: "side-wall" }),
      Matter.Bodies.rectangle(WIDTH / 2, HEIGHT + 8, WIDTH, 16, { isStatic: true, label: "floor" }),
    ];

    const pegs: Matter.Body[] = [];
    for (const sector of sectors) {
      const sectorWidth = sector.right - sector.left;
      const columns = Math.floor(sectorWidth / 31);
      for (let row = 0; row < PEG_ROWS; row += 1) {
        const y = 104 + (row * (SCORE_LINE - 146)) / Math.max(1, PEG_ROWS - 1);
        const spacing = sectorWidth / Math.max(1, columns);
        for (let column = 0; column < columns; column += 1) {
          const offset = row % 2 === 0 ? 0 : spacing / 2;
          const x = sector.left + spacing * (column + 0.5) + offset;
          if (x < sector.left + 8 || x > sector.right - 8) continue;
          pegs.push(Matter.Bodies.circle(x + (Math.random() - 0.5) * 5, y, 4, {
            isStatic: true,
            restitution: 0.73,
            friction: 0,
            label: "bumper",
          }));
        }
      }
    }

    Matter.Composite.add(engine.world, [...sideWalls, ...dividers, ...pegs]);

    const active: ActiveMarble[] = [];
    const pocketed: PocketMarble[] = [];
    const counts = Object.fromEntries(runners.map((runner) => [runner.id, 0])) as Record<string, number>;
    const particles: Particle[] = [];
    let launched = 0;
    let settled = 0;
    let spawnAt = performance.now();
    let lastReportAt = 0;
    let lastTime = spawnAt;
    let accumulator = 0;
    let rafId = 0;
    let didFinish = false;
    const startedAt = spawnAt;

    const landMarble = (marble: ActiveMarble, sectorIndex: number) => {
      Matter.Composite.remove(engine.world, marble.body);
      counts[marble.runner.id] += 1;
      pocketed.push({ runner: marble.runner, color: marble.color, sectorIndex });
      settled += 1;
      const burstX = (sectors[sectorIndex].left + sectors[sectorIndex].right) / 2;
      for (let index = 0; index < 6; index += 1) {
        const angle = (Math.PI * 2 * index) / 6;
        particles.push({
          x: burstX,
          y: SCORE_LINE + 8,
          vx: Math.cos(angle) * (1 + Math.random() * 2),
          vy: Math.sin(angle) * (1 + Math.random() * 2) - 1.2,
          life: 0.45 + Math.random() * 0.35,
          color: marble.color,
        });
      }
      if (particles.length > 220) particles.splice(0, particles.length - 220);
    };

    const launchMarble = () => {
      // A uniform horizontal draw lands in each option's exact probability-sized area.
      const areaDraw = Math.random() * WIDTH;
      const sampledIndex = sectors.findIndex((sector, index) =>
        areaDraw >= sector.left && (areaDraw < sector.right || index === sectors.length - 1),
      );
      const sectorIndex = sampledIndex >= 0 ? sampledIndex : sectors.length - 1;
      const sector = sectors[sectorIndex];
      const sectorWidth = sector.right - sector.left;
      const radius = Math.max(0.08, Math.min(BASE_RADIUS, (sectorWidth - WALL_THICKNESS * 2) / 2));
      const minX = sector.left + radius + WALL_THICKNESS;
      const maxX = sector.right - radius - WALL_THICKNESS;
      const startX = maxX > minX
        ? minX + Math.random() * (maxX - minX)
        : (sector.left + sector.right) / 2;
      const body = Matter.Bodies.circle(startX, START_Y, radius, {
        restitution: 0.62,
        friction: 0.01,
        frictionAir: 0.002,
        density: 0.001,
        label: `marble:${sector.runner.id}`,
      });
      Matter.Body.setVelocity(body, { x: (Math.random() - 0.5) * 0.8, y: 0.12 + Math.random() * 0.12 });
      Matter.Composite.add(engine.world, body);
      active.push({ runner: sector.runner, body, color: sector.color, radius, trail: [] });
      launched += 1;
    };

    const draw = (elapsedMs: number) => {
      const background = context.createLinearGradient(0, 0, 0, HEIGHT);
      background.addColorStop(0, "#17172b");
      background.addColorStop(0.68, "#26223e");
      background.addColorStop(1, "#332d4c");
      context.clearRect(0, 0, WIDTH, HEIGHT);
      context.fillStyle = background;
      context.fillRect(0, 0, WIDTH, HEIGHT);

      for (const sector of sectors) {
        const sectorWidth = sector.right - sector.left;
        context.fillStyle = `${sector.color}13`;
        context.fillRect(sector.left, 0, sectorWidth, SCORE_LINE);
        context.fillStyle = `${sector.color}cc`;
        context.fillRect(sector.left + 1, SCORE_LINE, Math.max(0, sectorWidth - 2), HEIGHT - SCORE_LINE);
        context.strokeStyle = `${sector.color}75`;
        context.lineWidth = 1;
        context.beginPath();
        context.moveTo(sector.left, 0);
        context.lineTo(sector.left, HEIGHT);
        context.stroke();
        if (sectorWidth >= 52) {
          context.fillStyle = "#ffffff";
          context.font = "900 10px system-ui, sans-serif";
          context.textAlign = "center";
          context.fillText(`${sector.runner.label} · ${Math.round(sector.runner.probability * 100)}%`, sector.left + sectorWidth / 2, 19, sectorWidth - 5);
        context.font = "800 9px system-ui, sans-serif";
        context.fillText(`${counts[sector.runner.id] ?? 0}개 모음`, sector.left + sectorWidth / 2, SCORE_LINE + 28);
        }
      }
      context.strokeStyle = "#ffffff80";
      context.beginPath();
      context.moveTo(WIDTH, 0);
      context.lineTo(WIDTH, HEIGHT);
      context.stroke();

      context.save();
      context.translate(WIDTH / 2, 42);
      context.rotate(elapsedMs / 700);
      context.strokeStyle = "#f6cf7080";
      context.lineWidth = 2;
      context.beginPath();
      context.arc(0, 0, 23 + Math.sin(elapsedMs / 180) * 2, 0.2, Math.PI * 1.8);
      context.stroke();
      context.restore();
      context.textAlign = "center";
      context.fillStyle = "#f7dea0";
      context.font = "900 9px system-ui, sans-serif";
      context.fillText(`100 MARBLES  ${launched}/${TOTAL_MARBLES}`, WIDTH / 2, 39);

      for (const peg of pegs) {
        context.beginPath();
        context.arc(peg.position.x, peg.position.y, 4, 0, Math.PI * 2);
        context.fillStyle = "#d6c8f4";
        context.shadowColor = "#af91ff85";
        context.shadowBlur = 7;
        context.fill();
        context.shadowBlur = 0;
      }

      for (const marble of active) {
        if (marble.trail.length > 1) {
          context.beginPath();
          context.moveTo(marble.trail[0].x, marble.trail[0].y);
          for (const point of marble.trail.slice(1)) context.lineTo(point.x, point.y);
          context.strokeStyle = `${marble.color}55`;
          context.lineWidth = Math.max(1, marble.radius * 0.6);
          context.lineCap = "round";
          context.stroke();
        }
        const { x, y } = marble.body.position;
        context.beginPath();
        context.arc(x, y, marble.radius, 0, Math.PI * 2);
        context.fillStyle = marble.color;
        context.shadowColor = `${marble.color}bb`;
        context.shadowBlur = 9;
        context.fill();
        context.shadowBlur = 0;
        if (marble.radius > 3) {
          context.beginPath();
          context.arc(x - marble.radius * 0.35, y - marble.radius * 0.35, marble.radius * 0.28, 0, Math.PI * 2);
          context.fillStyle = "#ffffffcc";
          context.fill();
        }
      }

      const stacks = Array.from({ length: sectors.length }, () => 0);
      for (const marble of pocketed) {
        const index = stacks[marble.sectorIndex]++;
        const sector = sectors[marble.sectorIndex];
        const sectorWidth = sector.right - sector.left;
        const dotRadius = Math.max(0.65, Math.min(2.5, sectorWidth / 14));
        const columns = Math.max(1, Math.floor(sectorWidth / (dotRadius * 2.4)));
        const column = index % columns;
        const row = Math.floor(index / columns);
        const x = sector.left + (column + 0.5) * (sectorWidth / columns);
        const y = SCORE_LINE + 10 + row * (dotRadius * 2.2);
        if (y > HEIGHT - 2) continue;
        context.beginPath();
        context.arc(x, y, dotRadius, 0, Math.PI * 2);
        context.fillStyle = marble.color;
        context.fill();
      }

      for (let index = particles.length - 1; index >= 0; index -= 1) {
        const particle = particles[index];
        context.globalAlpha = Math.max(0, Math.min(1, particle.life * 1.7));
        context.fillStyle = particle.color;
        context.beginPath();
        context.arc(particle.x, particle.y, 2, 0, Math.PI * 2);
        context.fill();
        context.globalAlpha = 1;
      }
    };

    const finish = () => {
      if (didFinish) return;
      didFinish = true;
      const order = [...runners]
        .sort((a, b) => counts[b.id] - counts[a.id] || b.probability - a.probability)
        .map((runner) => runner.id);
      callbacksRef.current.onProgress({ launched, settled, elapsedMs: Math.min(performance.now() - startedAt, MAX_RACE_MS), counts: { ...counts } });
      callbacksRef.current.onFinish(order, { ...counts });
    };

    const frame = (now: number) => {
      const elapsedMs = now - startedAt;
      if (launched < TOTAL_MARBLES && now >= spawnAt) {
        launchMarble();
        spawnAt = now + RELEASE_INTERVAL_MS;
      }

      accumulator += Math.min(now - lastTime, 48);
      lastTime = now;
      while (accumulator >= STEP_MS) {
        Matter.Engine.update(engine, STEP_MS);
        accumulator -= STEP_MS;
        for (let index = active.length - 1; index >= 0; index -= 1) {
          const marble = active[index];
          if (marble.body.position.y + marble.radius < SCORE_LINE) continue;
          const sectorIndex = sectors.findIndex((sector) => sector.runner.id === marble.runner.id);
          landMarble(marble, Math.max(0, sectorIndex));
          active.splice(index, 1);
        }
      }

      for (const marble of active) {
        marble.trail.push({ x: marble.body.position.x, y: marble.body.position.y });
        if (marble.trail.length > 5) marble.trail.shift();
      }
      for (let index = particles.length - 1; index >= 0; index -= 1) {
        const particle = particles[index];
        particle.x += particle.vx;
        particle.y += particle.vy;
        particle.vy += 0.05;
        particle.life -= 1 / 60;
        if (particle.life <= 0) particles.splice(index, 1);
      }

      draw(elapsedMs);
      if (now - lastReportAt > 220) {
        lastReportAt = now;
        callbacksRef.current.onProgress({ launched, settled, elapsedMs, counts: { ...counts } });
      }

      if (launched === TOTAL_MARBLES && settled === TOTAL_MARBLES) {
        finish();
        return;
      }
      if (elapsedMs >= MAX_RACE_MS) {
        for (const marble of [...active]) {
          const sectorIndex = sectors.findIndex((sector) => sector.runner.id === marble.runner.id);
          landMarble(marble, Math.max(0, sectorIndex));
        }
        active.length = 0;
        finish();
        return;
      }
      rafId = window.requestAnimationFrame(frame);
    };

    draw(0);
    rafId = window.requestAnimationFrame(frame);
    return () => {
      window.cancelAnimationFrame(rafId);
      Matter.Engine.clear(engine);
      Matter.Composite.clear(engine.world, false);
    };
  }, [runners, runId]);

  return <canvas className="race-track-canvas" ref={canvasRef} aria-label="Jev 확률에 따라 너비가 나뉜 경기장에서 구슬 100개를 떨어뜨리는 물리 게임" role="img" />;
}
