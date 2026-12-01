"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import Matter from "matter-js";

type Option = { id: string; label: string };
type RankedOption = Option & { probability: number };
type Phase = "setup" | "loading" | "ready" | "racing" | "results";

const MAX_OPTIONS = 6;
const COLORS = ["#7354e4", "#f18a45", "#2e9b77", "#e35c79", "#4187d2", "#c29428", "#8651a7", "#3d9caa"];

function probability(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, value) : undefined;
}

function startAdvantageSteps(option: RankedOption, runners: RankedOption[]) {
  const highestProbability = runners[0]?.probability ?? 0;
  return highestProbability > 0 ? Math.round((option.probability / highestProbability) * 3) : 0;
}

function normalizeProbabilities(options: Option[], answer: Record<string, unknown>): RankedOption[] {
  const raw = answer.probabilities && typeof answer.probabilities === "object"
    ? answer.probabilities as Record<string, unknown>
    : {};
  const values = options.map((option) => probability(raw[option.id]));
  const total = values.reduce<number>((sum, value) => sum + (value ?? 0), 0);

  if (total > 0) {
    return options.map((option, index) => ({
      ...option,
      probability: (values[index] ?? 0) / total,
    })).sort((a, b) => b.probability - a.probability);
  }

  const chosenId = typeof answer.choice === "string" ? answer.choice : "";
  const hasChosenOption = options.some((option) => option.id === chosenId);
  const fallback = options.map((option) => ({
    ...option,
    probability: hasChosenOption
      ? option.id === chosenId ? 0.6 : 0.4 / Math.max(1, options.length - 1)
      : 1 / options.length,
  }));
  return fallback.sort((a, b) => b.probability - a.probability);
}

function PhysicsRace({ runners, runId, onFinish }: {
  runners: RankedOption[];
  runId: number;
  onFinish: (order: string[]) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onFinishRef = useRef(onFinish);
  useEffect(() => { onFinishRef.current = onFinish; }, [onFinish]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    const WIDTH = 420;
    const compact = window.innerWidth <= 600;
    const HEIGHT = compact ? Math.round(Math.max(340, Math.min(440, window.innerHeight * 0.52))) : 620;
    const START_LINE_Y = compact ? 80 : 113;
    const FINISH_Y = HEIGHT - (compact ? 46 : 65);
    const MAX_HEADSTART = Math.min(compact ? 38 : 52, HEIGHT * 0.1);
    const PEG_ROWS = compact ? 7 : 10;
    const FIRST_PEG_Y = START_LINE_Y + MAX_HEADSTART + 30;
    const LAST_PEG_Y = FINISH_Y - 26;
    const STEP_MS = 1000 / 60;
    const engine = Matter.Engine.create({
      gravity: { x: 0, y: 1, scale: 0.001 },
      enableSleeping: false,
      positionIterations: 7,
      velocityIterations: 5,
    });
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = WIDTH * dpr;
    canvas.height = HEIGHT * dpr;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);

    const pegs: Matter.Body[] = [];
    const leftWall = Matter.Bodies.rectangle(-8, HEIGHT / 2, 18, HEIGHT + 80, { isStatic: true, label: "wall" });
    const rightWall = Matter.Bodies.rectangle(WIDTH + 8, HEIGHT / 2, 18, HEIGHT + 80, { isStatic: true, label: "wall" });
    const floor = Matter.Bodies.rectangle(WIDTH / 2, HEIGHT + 25, WIDTH, 50, { isStatic: true, label: "floor" });

    for (let row = 0; row < PEG_ROWS; row += 1) {
      const y = FIRST_PEG_Y + (row * (LAST_PEG_Y - FIRST_PEG_Y)) / Math.max(1, PEG_ROWS - 1);
      const offset = row % 2 === 0 ? 0 : 18;
      for (let x = 25 + offset; x < WIDTH - 15; x += 36) {
        const jitter = (Math.random() - 0.5) * 9;
        pegs.push(Matter.Bodies.circle(x + jitter, y, 4.5, {
          isStatic: true,
          restitution: 0.76,
          friction: 0,
          label: "peg",
        }));
      }
    }

    const balls = runners.map((runner, index) => {
      const advantage = startAdvantageSteps(runner, runners) / 3;
      const spacing = WIDTH - 92;
      const x = runners.length === 1
        ? WIDTH / 2
        : 46 + (index * spacing) / (runners.length - 1);
      const ball = Matter.Bodies.circle(x + (Math.random() - 0.5) * 3, START_LINE_Y + advantage * MAX_HEADSTART, 10, {
        restitution: 0.64,
        friction: 0.008,
        frictionAir: 0.001,
        density: 0.0011,
        label: `runner:${runner.id}`,
      });
      Matter.Body.setVelocity(ball, { x: (Math.random() - 0.5) * 0.65, y: 0.16 });
      return { runner, body: ball, color: COLORS[index % COLORS.length], trail: [] as { x: number; y: number }[], finished: false };
    });

    Matter.Composite.add(engine.world, [leftWall, rightWall, floor, ...pegs, ...balls.map((ball) => ball.body)]);

    const draw = () => {
      const gradient = context.createLinearGradient(0, 0, 0, HEIGHT);
      gradient.addColorStop(0, "#fffdf7");
      gradient.addColorStop(1, "#f9f7ff");
      context.clearRect(0, 0, WIDTH, HEIGHT);
      context.fillStyle = gradient;
      context.fillRect(0, 0, WIDTH, HEIGHT);

      context.strokeStyle = "#e8e3f3";
      context.lineWidth = 1;
      context.setLineDash([4, 7]);
      context.beginPath();
      context.moveTo(18, START_LINE_Y);
      context.lineTo(WIDTH - 18, START_LINE_Y);
      context.stroke();
      context.setLineDash([]);

      context.strokeStyle = "#eee9f6";
      context.lineWidth = 1;
      context.setLineDash([2, 6]);
      for (let step = 1; step <= 3; step += 1) {
        const y = START_LINE_Y + (MAX_HEADSTART * step) / 3;
        context.beginPath();
        context.moveTo(28, y);
        context.lineTo(WIDTH - 18, y);
        context.stroke();
        context.fillStyle = "#a59cb8";
        context.font = "700 8px system-ui, sans-serif";
        context.textAlign = "left";
        context.fillText(`+${step}`, 5, y + 3);
      }
      context.setLineDash([]);

      for (const peg of pegs) {
        context.beginPath();
        context.arc(peg.position.x, peg.position.y, 4.5, 0, Math.PI * 2);
        context.fillStyle = "#d8d2e7";
        context.fill();
        context.beginPath();
        context.arc(peg.position.x - 1, peg.position.y - 1, 1.4, 0, Math.PI * 2);
        context.fillStyle = "#fff";
        context.fill();
      }

      context.fillStyle = "#8273b5";
      context.font = "800 10px system-ui, sans-serif";
      context.textAlign = "left";
      context.fillText("START · 확률↑ = 결승에 더 가까워요", 17, START_LINE_Y - 8);
      context.textAlign = "right";
      context.fillText("FINISH", WIDTH - 17, FINISH_Y - 8);
      context.strokeStyle = "#d9c994";
      context.lineWidth = 2;
      context.setLineDash([7, 5]);
      context.beginPath();
      context.moveTo(0, FINISH_Y);
      context.lineTo(WIDTH, FINISH_Y);
      context.stroke();
      context.setLineDash([]);

      for (const item of balls) {
        if (item.trail.length > 1 && !item.finished) {
          context.beginPath();
          context.moveTo(item.trail[0].x, item.trail[0].y);
          for (const point of item.trail.slice(1)) context.lineTo(point.x, point.y);
          context.strokeStyle = `${item.color}42`;
          context.lineWidth = 3;
          context.lineCap = "round";
          context.stroke();
        }

        const { x, y } = item.body.position;
        context.beginPath();
        context.arc(x, y, 10, 0, Math.PI * 2);
        context.fillStyle = item.color;
        context.shadowColor = `${item.color}55`;
        context.shadowBlur = 9;
        context.fill();
        context.shadowBlur = 0;
        context.beginPath();
        context.arc(x - 3, y - 3, 2.3, 0, Math.PI * 2);
        context.fillStyle = "#ffffffb8";
        context.fill();
        context.fillStyle = "#fff";
        context.font = "900 8px system-ui, sans-serif";
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.fillText(String(runners.indexOf(item.runner) + 1), x, y + 1);
        context.textBaseline = "alphabetic";
      }
    };

    let rafId = 0;
    let previousTime = performance.now();
    let accumulator = 0;
    const startedAt = previousTime;
    let didFinish = false;
    const finishOrder: string[] = [];

    const finishBall = (item: typeof balls[number]) => {
      if (item.finished) return;
      item.finished = true;
      finishOrder.push(item.runner.id);
      Matter.Body.setVelocity(item.body, { x: 0, y: 0 });
      Matter.Body.setStatic(item.body, true);
    };

    const frame = (now: number) => {
      accumulator += Math.min(now - previousTime, 48);
      previousTime = now;
      while (accumulator >= STEP_MS) {
        Matter.Engine.update(engine, STEP_MS);
        accumulator -= STEP_MS;

        const crossing = balls
          .filter((item) => !item.finished && item.body.position.y + 10 >= FINISH_Y)
          .sort((a, b) => b.body.position.y - a.body.position.y);
        crossing.forEach(finishBall);

        if (now - startedAt > 10000) {
          balls
            .filter((item) => !item.finished)
            .sort((a, b) => b.body.position.y - a.body.position.y || Math.random() - 0.5)
            .forEach(finishBall);
        }
      }

      for (const item of balls) {
        if (!item.finished) {
          item.trail.push({ x: item.body.position.x, y: item.body.position.y });
          if (item.trail.length > 10) item.trail.shift();
        }
      }
      draw();

      if (!didFinish && finishOrder.length === balls.length) {
        didFinish = true;
        onFinishRef.current(finishOrder);
        return;
      }
      rafId = window.requestAnimationFrame(frame);
    };

    draw();
    rafId = window.requestAnimationFrame(frame);
    return () => {
      window.cancelAnimationFrame(rafId);
      Matter.Engine.clear(engine);
      Matter.Composite.clear(engine.world, false);
    };
  }, [runners, runId]);

  return <canvas className="race-track-canvas" ref={canvasRef} aria-label="구슬들이 물리 코스를 달리는 경기" role="img" />;
}

export default function ChoiceRacePage() {
  const [phase, setPhase] = useState<Phase>("setup");
  const [step, setStep] = useState(0);
  const [stateText, setStateText] = useState("");
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState<Option[]>([]);
  const [draftOption, setDraftOption] = useState("");
  const [rankedOptions, setRankedOptions] = useState<RankedOption[]>([]);
  const [finishOrder, setFinishOrder] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [runId, setRunId] = useState(0);
  const optionCounter = useRef(0);

  function addOption(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    const label = draftOption.trim();
    if (!label || options.length >= MAX_OPTIONS) return;
    if (options.some((option) => option.label.toLocaleLowerCase() === label.toLocaleLowerCase())) {
      setError("이미 추가한 선택지예요. 다른 선택지를 적어주세요.");
      return;
    }
    optionCounter.current += 1;
    setOptions((current) => [...current, { id: `option_${optionCounter.current}`, label }]);
    setDraftOption("");
    setError("");
  }

  function removeOption(id: string) {
    setOptions((current) => current.filter((option) => option.id !== id));
    setError("");
  }

  function goBack() {
    if (phase !== "setup" && phase !== "loading") {
      setPhase("setup");
      setStep(2);
      setError("");
      return;
    }
    if (step > 0) {
      setStep((current) => current - 1);
      setError("");
    }
  }

  async function askJev() {
    if (options.length < 2) return;
    setPhase("loading");
    setError("");
    try {
      const response = await fetch("/api/decisions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          state: stateText.trim(),
          questions: [{
            id: "race_choice",
            type: "choice",
            instructions: question.trim(),
            options: options.map((option) => ({ ...option, description: "" })),
          }],
        }),
      });
      const data = await response.json() as {
        error?: string;
        answers?: Record<string, Record<string, unknown>>;
      };
      if (!response.ok) throw new Error(data.error ?? "Jev에게 물어보지 못했어요. 잠시 후 다시 해주세요.");
      const answer = data.answers?.race_choice;
      if (!answer || answer.type !== "choice") throw new Error("Jev의 선택 결과를 읽지 못했어요. 다시 시도해 주세요.");
      setRankedOptions(normalizeProbabilities(options, answer));
      setFinishOrder([]);
      setPhase("ready");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "요청 중 문제가 생겼어요.");
      setPhase("setup");
      setStep(2);
    }
  }

  function startRace() {
    setFinishOrder([]);
    setRunId((current) => current + 1);
    setPhase("racing");
  }

  function finishRace(order: string[]) {
    setFinishOrder(order);
    setPhase("results");
  }

  function startOver() {
    setStateText("");
    setQuestion("");
    setOptions([]);
    setDraftOption("");
    setRankedOptions([]);
    setFinishOrder([]);
    setError("");
    setStep(0);
    optionCounter.current = 0;
    setPhase("setup");
  }

  const winnerId = finishOrder[0];
  const winner = rankedOptions.find((option) => option.id === winnerId);
  const jevFavorite = rankedOptions[0];
  const activeStep = phase === "setup" || phase === "loading" ? step : 2;

  return (
    <main className="race-app">
      <header className="race-topbar">
        <Link className="race-back" href="/">← 게임 선택</Link>
        <span className="race-top-label">JEV · CHOICE RACE</span>
      </header>

      {(phase === "setup" || phase === "loading") && (
        <section className="race-card-shell">
          <div className="race-progress-head">
            <span className="step-label">경주 만들기</span>
            <span className="race-step-count">{activeStep + 1} / 3</span>
          </div>
          <div className="race-progress" aria-hidden="true">
            {[0, 1, 2].map((index) => <span className={index <= activeStep ? "is-done" : ""} key={index} />)}
          </div>

          {activeStep === 0 && (
            <>
              <p className="race-prompt-kicker">1 · 상황</p>
              <h1 className="race-prompt-title">어떤 상황에서<br />고르고 있나요?</h1>
              <p className="race-prompt-help">Jev와 구슬들이 참고할 배경을 편하게 적어주세요.</p>
              <textarea
                className="race-textarea"
                value={stateText}
                onChange={(event) => setStateText(event.target.value)}
                placeholder="예: 비 오는 금요일 저녁, 친구들과 배달 메뉴를 정하려고 해요."
                maxLength={8000}
                aria-label="상황"
              />
              <span className="race-example">상황은 자세할수록 선택이 재미있어져요</span>
            </>
          )}

          {activeStep === 1 && (
            <>
              <p className="race-prompt-kicker">2 · 질문</p>
              <h1 className="race-prompt-title">무엇을 결정하고<br />싶은가요?</h1>
              <p className="race-prompt-help">선택지 중 하나를 고르게 될 질문을 적어주세요.</p>
              <textarea
                className="race-textarea"
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                placeholder="예: 오늘 저녁에 가장 잘 어울리는 메뉴는?"
                maxLength={1000}
                aria-label="Jev에게 할 질문"
              />
              <span className="race-example">“가장 좋은 건?”처럼 하나를 고르는 질문이 좋아요</span>
            </>
          )}

          {activeStep === 2 && (
            <>
              <p className="race-prompt-kicker">3 · 선택지</p>
              <h1 className="race-prompt-title">경주에 참가할<br />선택지는 무엇인가요?</h1>
              <p className="race-prompt-help">하나씩 적고 추가해 주세요. Jev가 확률이 높은 순으로 출발선에 세워요.</p>
              <form className="race-add-row" onSubmit={addOption}>
                <input
                  className="race-text-input"
                  value={draftOption}
                  onChange={(event) => { setDraftOption(event.target.value); setError(""); }}
                  placeholder={options.length ? "다음 선택지 입력" : "첫 번째 선택지"}
                  maxLength={100}
                  aria-label="선택지 입력"
                />
                <button className="race-primary" type="submit" disabled={!draftOption.trim() || options.length >= MAX_OPTIONS}>추가 <span>＋</span></button>
              </form>
              <ul className="race-option-list" aria-label="추가한 선택지">
                {options.map((option, index) => (
                  <li className="race-option-item" key={option.id}>
                    <span className="race-option-number">{index + 1}</span>
                    <b>{option.label}</b>
                    <button type="button" onClick={() => removeOption(option.id)} aria-label={`${option.label} 삭제`}>×</button>
                  </li>
                ))}
              </ul>
              <p className="race-option-limit">최소 2개, 최대 {MAX_OPTIONS}개까지 추가할 수 있어요.</p>
            </>
          )}

          {error && <div className="race-error" role="alert">{error}</div>}

          <div className="race-actions">
            {activeStep > 0 ? (
              <button className="race-secondary" type="button" onClick={goBack} disabled={phase === "loading"}>← 이전</button>
            ) : <span />}
            {activeStep < 2 ? (
              <button
                className="race-primary"
                type="button"
                onClick={() => setStep((current) => current + 1)}
                disabled={phase === "loading" || (activeStep === 0 ? !stateText.trim() : !question.trim())}
              >다음 <span>→</span></button>
            ) : (
              <button className="race-primary" type="button" onClick={() => void askJev()} disabled={phase === "loading" || options.length < 2}>
                {phase === "loading" ? "Jev가 확률을 계산하는 중…" : <>Jev에게 묻고 출발선 보기 <span>→</span></>}
              </button>
            )}
          </div>
        </section>
      )}

      {phase === "ready" && (
        <section className="race-card-shell">
          <div className="race-ready-head">
            <p className="race-prompt-kicker">Jev가 출발 순서를 정했어요</p>
            <h1 className="race-prompt-title">확률 출발선</h1>
            <p>상황: {stateText}<br />질문: {question}</p>
          </div>
          <ol className="race-start-list">
            {rankedOptions.map((option, index) => (
              <li className="race-start-item" key={option.id}>
                <span className="race-start-rank">{index + 1}</span>
                <span className="race-start-name">{option.label}</span>
                <span className="race-start-pct">{Math.round(option.probability * 100)}% · {startAdvantageSteps(option, rankedOptions)}칸 앞</span>
              </li>
            ))}
          </ol>
          <p className="race-headstart-note"><b>Jev 확률을 출발 위치로 바꿔요.</b> 확률 1위는 최대 3칸 앞에서 시작하고, 나머지는 확률에 비례해 출발해요. 장애물에 부딪히면 역전도 가능합니다.</p>
          <div className="race-actions">
            <button className="race-secondary" type="button" onClick={goBack}>← 선택지 수정</button>
            <button className="race-primary" type="button" onClick={startRace}>출발! <span>🏁</span></button>
          </div>
        </section>
      )}

      {(phase === "racing" || phase === "results") && (
        <section className="race-card-shell race-live-shell" aria-live="polite">
          <div className="race-ready-head">
            <p className="race-prompt-kicker">{phase === "racing" ? "구슬들이 달리고 있어요" : "결승선 통과!"}</p>
            <h1 className="race-prompt-title">{phase === "racing" ? "누가 먼저 도착할까요?" : "이번 경주의 순위"}</h1>
            {phase === "racing" && <p>확률이 높을수록 결승선에 가까운 곳에서 출발해요. 충돌로 역전도 가능!</p>}
          </div>

          <div className="race-track-frame">
            <PhysicsRace runners={rankedOptions} runId={runId} onFinish={finishRace} />
          </div>
          <div className="race-legend" aria-label="선택지별 Jev 확률">
            {rankedOptions.map((option, index) => (
              <div className="race-legend-item" key={option.id}>
                <i className="race-legend-dot" style={{ background: COLORS[index % COLORS.length] }} />
                <b>{option.label}</b><small>{Math.round(option.probability * 100)}%</small><em>{startAdvantageSteps(option, rankedOptions)}칸 앞</em>
              </div>
            ))}
          </div>

          {phase === "racing" ? (
            <p className="race-status" role="status">구슬이 코스를 통과하고 있어요…</p>
          ) : (
            <>
              {winner && (
                <div className="race-result-winner">
                  <small>이번 레이스 1위</small>
                  <strong>{winner.label}</strong>
                  <span>{winner.id === jevFavorite?.id ? "Jev의 1순위가 그대로 우승했어요!" : `Jev의 1순위 ${jevFavorite?.label}을(를) 제치고 우승했어요!`}</span>
                </div>
              )}
              <ol className="race-results-list" aria-label="최종 순위">
                {finishOrder.map((id, index) => {
                  const option = rankedOptions.find((runner) => runner.id === id);
                  if (!option) return null;
                  return <li key={id}><b>{index + 1}위</b><span>{option.label}</span><small>Jev 확률 {Math.round(option.probability * 100)}%</small></li>;
                })}
              </ol>
              <div className="race-actions">
                <button className="race-secondary" type="button" onClick={startOver}>처음부터</button>
                <button className="race-primary" type="button" onClick={startRace}>같은 확률로 다시 경주 <span>↻</span></button>
              </div>
            </>
          )}
          <p className="race-disclaimer">Jev의 확률은 출발에 작은 이점만 줘요. 경주 결과는 물리 시뮬레이션과 무작위 코스에 따라 달라집니다.</p>
        </section>
      )}
    </main>
  );
}
