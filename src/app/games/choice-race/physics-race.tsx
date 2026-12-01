"use client";

import { useEffect, useRef } from "react";
import Matter from "matter-js";

type Runner = { id: string; label: string; probability: number; marbleCount: number };
export type RaceProgress = {
  launched: number;
  settled: number;
  elapsedMs: number;
  scores: Record<string, number>;
};

type Props = {
  runners: Runner[];
  runId: number;
  onProgress: (progress: RaceProgress) => void;
  onFinish: (order: string[], scores: Record<string, number>) => void;
};

const COLORS = ["#7354e4", "#f18a45", "#2e9b77", "#e35c79", "#4187d2", "#c29428"];
const SLOT_POINTS = [0, 1, 2, 3, 3, 2, 1, 0];
export const TOTAL_MARBLES = 100;
const MAX_RACE_MS = 27_000;
const RELEASE_INTERVAL_MS = 175;
const BALL_RADIUS = 5.5;

type ActiveMarble = {
  runner: Runner;
  body: Matter.Body;
  color: string;
  trail: { x: number; y: number }[];
};
type PocketMarble = { runner: Runner; color: string; slot: number };
type Particle = { x: number; y: number; vx: number; vy: number; life: number; color: string };

function makeSchedule(runners: Runner[]) {
  const schedule = runners.flatMap((runner) => Array.from({ length: runner.marbleCount }, () => runner));
  for (let index = schedule.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [schedule[index], schedule[swap]] = [schedule[swap], schedule[index]];
  }
  return schedule;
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
    const SCORE_LINE = HEIGHT - 68;
    const SLOT_HEIGHT = HEIGHT - SCORE_LINE;
    const PEG_ROWS = compact ? 8 : 13;
    const PEG_FIRST_Y = 112;
    const PEG_LAST_Y = SCORE_LINE - 40;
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

    const pegs: Matter.Body[] = [];
    const walls = [
      Matter.Bodies.rectangle(-8, HEIGHT / 2, 18, HEIGHT + 80, { isStatic: true, label: "wall" }),
      Matter.Bodies.rectangle(WIDTH + 8, HEIGHT / 2, 18, HEIGHT + 80, { isStatic: true, label: "wall" }),
      Matter.Bodies.rectangle(WIDTH / 2, HEIGHT + 22, WIDTH, 44, { isStatic: true, label: "floor" }),
    ];

    for (let row = 0; row < PEG_ROWS; row += 1) {
      const y = PEG_FIRST_Y + (row * (PEG_LAST_Y - PEG_FIRST_Y)) / Math.max(1, PEG_ROWS - 1);
      const offset = row % 2 === 0 ? 0 : 17;
      for (let x = 20 + offset; x < WIDTH - 12; x += 34) {
        const jitter = (Math.random() - 0.5) * 7;
        pegs.push(Matter.Bodies.circle(x + jitter, y, 4.4, {
          isStatic: true,
          restitution: 0.74,
          friction: 0,
          label: "bumper",
        }));
      }
    }

    const pocketDividers = Array.from({ length: SLOT_POINTS.length - 1 }, (_, index) => {
      const x = ((index + 1) * WIDTH) / SLOT_POINTS.length;
      return Matter.Bodies.rectangle(x, SCORE_LINE + SLOT_HEIGHT / 2, 4, SLOT_HEIGHT, {
        isStatic: true,
        label: "score-divider",
      });
    });

    Matter.Composite.add(engine.world, [...walls, ...pegs, ...pocketDividers]);

    const schedule = makeSchedule(runners);
    const active: ActiveMarble[] = [];
    const pocketed: PocketMarble[] = [];
    const particles: Particle[] = [];
    const scores = Object.fromEntries(runners.map((runner) => [runner.id, 0])) as Record<string, number>;
    let launched = 0;
    let settled = 0;
    let spawnAt = performance.now();
    let lastReportAt = 0;
    let lastTime = spawnAt;
    let accumulator = 0;
    let rafId = 0;
    let didFinish = false;
    const startedAt = spawnAt;

    const landMarble = (marble: ActiveMarble, slot: number) => {
      Matter.Composite.remove(engine.world, marble.body);
      const points = SLOT_POINTS[slot];
      scores[marble.runner.id] += points;
      pocketed.push({ runner: marble.runner, color: marble.color, slot });
      settled += 1;
      for (let index = 0; index < 7; index += 1) {
        const angle = (Math.PI * 2 * index) / 7;
        particles.push({
          x: ((slot + 0.5) * WIDTH) / SLOT_POINTS.length,
          y: SCORE_LINE + 8,
          vx: Math.cos(angle) * (1 + Math.random() * 2.5),
          vy: Math.sin(angle) * (1 + Math.random() * 2.5) - 1.5,
          life: 0.55 + Math.random() * 0.35,
          color: marble.color,
        });
      }
      if (particles.length > 260) particles.splice(0, particles.length - 260);
    };

    const launchMarble = (runner: Runner) => {
      const color = COLORS[runners.findIndex((item) => item.id === runner.id) % COLORS.length];
      const body = Matter.Bodies.circle(32 + Math.random() * (WIDTH - 64), 48, BALL_RADIUS, {
        restitution: 0.58,
        friction: 0.012,
        frictionAir: 0.002,
        density: 0.001,
        label: `marble:${runner.id}`,
      });
      Matter.Body.setVelocity(body, { x: (Math.random() - 0.5) * 1.15, y: 0.12 + Math.random() * 0.1 });
      Matter.Composite.add(engine.world, body);
      active.push({ runner, body, color, trail: [] });
      launched += 1;
    };

    const draw = (elapsedMs: number) => {
      const background = context.createLinearGradient(0, 0, 0, HEIGHT);
      background.addColorStop(0, "#17172b");
      background.addColorStop(0.64, "#26223e");
      background.addColorStop(1, "#332d4c");
      context.clearRect(0, 0, WIDTH, HEIGHT);
      context.fillStyle = background;
      context.fillRect(0, 0, WIDTH, HEIGHT);

      // Glowing release chamber: the color mix mirrors the 100-marble allocation.
      context.save();
      context.translate(WIDTH / 2, 42);
      context.rotate(elapsedMs / 700);
      context.strokeStyle = "#f6cf7070";
      context.lineWidth = 2;
      context.beginPath();
      context.arc(0, 0, 24 + Math.sin(elapsedMs / 180) * 2, 0.2, Math.PI * 1.8);
      context.stroke();
      context.restore();
      context.textAlign = "center";
      context.fillStyle = "#f7dea0";
      context.font = "900 9px system-ui, sans-serif";
      context.fillText(`MARBLE DROP  ${launched}/${TOTAL_MARBLES}`, WIDTH / 2, 20);

      for (const peg of pegs) {
        context.beginPath();
        context.arc(peg.position.x, peg.position.y, 4.4, 0, Math.PI * 2);
        context.fillStyle = "#d6c8f4";
        context.shadowColor = "#af91ff85";
        context.shadowBlur = 7;
        context.fill();
        context.shadowBlur = 0;
        context.beginPath();
        context.arc(peg.position.x - 1, peg.position.y - 1, 1.4, 0, Math.PI * 2);
        context.fillStyle = "#ffffffcc";
        context.fill();
      }

      for (const marble of active) {
        if (marble.trail.length > 1) {
          context.beginPath();
          context.moveTo(marble.trail[0].x, marble.trail[0].y);
          for (const point of marble.trail.slice(1)) context.lineTo(point.x, point.y);
          context.strokeStyle = `${marble.color}55`;
          context.lineWidth = 2;
          context.lineCap = "round";
          context.stroke();
        }
        const { x, y } = marble.body.position;
        context.beginPath();
        context.arc(x, y, BALL_RADIUS, 0, Math.PI * 2);
        context.fillStyle = marble.color;
        context.shadowColor = `${marble.color}bb`;
        context.shadowBlur = 10;
        context.fill();
        context.shadowBlur = 0;
        context.beginPath();
        context.arc(x - 1.8, y - 1.8, 1.8, 0, Math.PI * 2);
        context.fillStyle = "#ffffffcc";
        context.fill();
      }

      for (let slot = 0; slot < SLOT_POINTS.length; slot += 1) {
        const slotWidth = WIDTH / SLOT_POINTS.length;
        const slotX = slot * slotWidth;
        const slotHeight = HEIGHT - SCORE_LINE;
        const value = SLOT_POINTS[slot];
        const color = value === 0 ? "#5a526d" : value === 1 ? "#426977" : value === 2 ? "#a56932" : "#bd8a2f";
        context.fillStyle = color;
        context.fillRect(slotX + 1, SCORE_LINE + 1, slotWidth - 2, slotHeight - 2);
        context.strokeStyle = "#ffffff38";
        context.lineWidth = 1;
        context.strokeRect(slotX + 1, SCORE_LINE + 1, slotWidth - 2, slotHeight - 2);
        context.textAlign = "center";
        context.fillStyle = "#ffffff";
        context.font = "900 11px system-ui, sans-serif";
        context.fillText(`${value}점`, slotX + slotWidth / 2, SCORE_LINE + 15);
      }

      const stacks = Array.from({ length: SLOT_POINTS.length }, () => 0);
      for (const marble of pocketed) {
        const index = stacks[marble.slot]++;
        const columnCount = 6;
        const slotWidth = WIDTH / SLOT_POINTS.length;
        const column = index % columnCount;
        const row = Math.floor(index / columnCount);
        const x = marble.slot * slotWidth + slotWidth / 2 + (column - (columnCount - 1) / 2) * 6.2;
        const y = SCORE_LINE + 31 + row * 7;
        if (y > HEIGHT - 3) continue;
        context.beginPath();
        context.arc(x, y, 2.5, 0, Math.PI * 2);
        context.fillStyle = marble.color;
        context.fill();
      }

      for (let index = particles.length - 1; index >= 0; index -= 1) {
        const particle = particles[index];
        context.globalAlpha = Math.max(0, Math.min(1, particle.life * 1.7));
        context.fillStyle = particle.color;
        context.beginPath();
        context.arc(particle.x, particle.y, 2.2, 0, Math.PI * 2);
        context.fill();
        context.globalAlpha = 1;
      }
    };

    const finish = () => {
      if (didFinish) return;
      didFinish = true;
      const order = [...runners]
        .sort((a, b) => scores[b.id] - scores[a.id] || b.marbleCount - a.marbleCount)
        .map((runner) => runner.id);
      callbacksRef.current.onProgress({ launched, settled, elapsedMs: Math.min(performance.now() - startedAt, MAX_RACE_MS), scores: { ...scores } });
      callbacksRef.current.onFinish(order, { ...scores });
    };

    const frame = (now: number) => {
      const elapsedMs = now - startedAt;
      if (launched < schedule.length && now >= spawnAt) {
        launchMarble(schedule[launched]);
        spawnAt = now + RELEASE_INTERVAL_MS;
      }

      accumulator += Math.min(now - lastTime, 48);
      lastTime = now;
      while (accumulator >= STEP_MS) {
        Matter.Engine.update(engine, STEP_MS);
        accumulator -= STEP_MS;

        for (let index = active.length - 1; index >= 0; index -= 1) {
          const marble = active[index];
          if (marble.body.position.y + BALL_RADIUS < SCORE_LINE) continue;
          const slot = Math.max(0, Math.min(SLOT_POINTS.length - 1, Math.floor((marble.body.position.x / WIDTH) * SLOT_POINTS.length)));
          landMarble(marble, slot);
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
        callbacksRef.current.onProgress({ launched, settled, elapsedMs, scores: { ...scores } });
      }

      if (launched === schedule.length && settled === schedule.length) {
        finish();
        return;
      }
      if (elapsedMs >= MAX_RACE_MS) {
        for (const marble of [...active]) {
          const slot = Math.max(0, Math.min(SLOT_POINTS.length - 1, Math.floor((marble.body.position.x / WIDTH) * SLOT_POINTS.length)));
          landMarble(marble, slot);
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

  return <canvas className="race-track-canvas" ref={canvasRef} aria-label="선택지별 구슬 100개가 물리 코스를 달려 점수를 모으는 게임" role="img" />;
}
