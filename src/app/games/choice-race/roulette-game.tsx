"use client";

import { useEffect, useRef, useState } from "react";

type Option = { id: string; label: string; probability: number };
type Props = { options: Option[]; runId: number; onStart: () => void; onFinish: (winnerId: string) => void };

const COLORS = ["#7354e4", "#f18a45", "#2e9b77", "#e35c79", "#4187d2", "#c29428"];
const CENTER = 200;
const RADIUS = 184;

function pointAt(angle: number, radius: number) {
  const radians = (angle * Math.PI) / 180;
  return { x: CENTER + Math.sin(radians) * radius, y: CENTER - Math.cos(radians) * radius };
}

function slicePath(start: number, end: number) {
  if (end - start >= 359.99) return `M ${CENTER} ${CENTER - RADIUS} A ${RADIUS} ${RADIUS} 0 1 1 ${CENTER} ${CENTER + RADIUS} A ${RADIUS} ${RADIUS} 0 1 1 ${CENTER} ${CENTER - RADIUS} Z`;
  const from = pointAt(start, RADIUS);
  const to = pointAt(end, RADIUS);
  const largeArc = end - start > 180 ? 1 : 0;
  return `M ${CENTER} ${CENTER} L ${from.x} ${from.y} A ${RADIUS} ${RADIUS} 0 ${largeArc} 1 ${to.x} ${to.y} Z`;
}

export default function RouletteGame({ options, runId, onStart, onFinish }: Props) {
  const wheelRef = useRef<HTMLDivElement>(null);
  const [power, setPower] = useState(5);
  const [started, setStarted] = useState(false);
  const [finished, setFinished] = useState(false);
  const callbacksRef = useRef({ onStart, onFinish });
  useEffect(() => { callbacksRef.current = { onStart, onFinish }; }, [onStart, onFinish]);

  function startSpin() {
    if (started || finished) return;
    setStarted(true);
    callbacksRef.current.onStart();
  }

  useEffect(() => {
    const wheel = wheelRef.current;
    if (!wheel || !started) return;

    const roll = Math.random();
    let cumulative = 0;
    let winnerId = options[options.length - 1]?.id ?? "";
    for (const option of options) {
      cumulative += option.probability;
      if (roll < cumulative) {
        winnerId = option.id;
        break;
      }
    }
    const randomAngle = roll * 360;
    const stopOffset = (360 - randomAngle) % 360;
    const rotations = 5 + power * 1.7 + Math.random() * 2;
    const animation = wheel.animate(
      [
        { transform: "rotate(0deg)" },
        { transform: `rotate(${rotations * 360 + stopOffset}deg)` },
      ],
      { duration: 4300 + power * 520, easing: "cubic-bezier(.1,.68,.14,1)", fill: "forwards" },
    );
    animation.onfinish = () => {
      setFinished(true);
      callbacksRef.current.onFinish(winnerId);
    };
    return () => animation.cancel();
  }, [options, runId, started, power]);

  const sectors = options.map((option, index) => {
    const start = options.slice(0, index).reduce((sum, previous) => sum + previous.probability * 360, 0);
    const end = index === options.length - 1 ? 360 : start + option.probability * 360;
    return { option, color: COLORS[index % COLORS.length], start, end };
  });

  return (
    <div className="roulette-game-shell">
      <div className="roulette-stage">
        <div className="roulette-pointer" aria-hidden="true" />
        <div className="roulette-wheel-rotor" ref={wheelRef}>
          <svg className="roulette-wheel-svg" viewBox="0 0 400 400" role="img" aria-label="확률 크기별로 나뉜 룰렛">
            {sectors.map(({ option, color, start, end }) => {
              const midpoint = (start + end) / 2;
              const labelPoint = pointAt(midpoint, 116);
              const area = end - start;
              return (
                <g key={option.id}>
                  <path d={slicePath(start, end)} fill={color} stroke="#fff" strokeWidth="2" />
                  {area >= 18 && (
                    <text x={labelPoint.x} y={labelPoint.y} fill="#fff" textAnchor="middle" dominantBaseline="middle" fontSize={area < 35 ? 9 : 12} fontWeight="800">
                      {option.label.length > 11 ? `${option.label.slice(0, 10)}…` : option.label}
                    </text>
                  )}
                </g>
              );
            })}
            <circle cx={CENTER} cy={CENTER} r="27" fill="#fff8e6" stroke="#e5c878" strokeWidth="4" />
            <circle cx={CENTER} cy={CENTER} r="8" fill="#bd8c2e" />
          </svg>
        </div>
      </div>
      <div className="roulette-controls">
        <label htmlFor="roulette-power">돌리는 힘 <output>{power * 10}%</output></label>
        <input id="roulette-power" type="range" min="1" max="10" value={power} disabled={started} onChange={(event) => setPower(Number(event.target.value))} />
        <div className="roulette-power-scale"><span>살살</span><span>강하게</span></div>
        <button className="race-primary" type="button" onClick={startSpin} disabled={started || finished}>
          {finished ? "룰렛 결과 완료" : started ? "룰렛 회전 중…" : `파워 ${power * 10}%로 룰렛 돌리기`}
        </button>
        <small>힘은 회전 수와 속도를 바꿔요. 당첨 확률은 룰렛 칸의 크기로 정해집니다.</small>
      </div>
    </div>
  );
}
