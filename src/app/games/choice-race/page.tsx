"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import type { FormEvent } from "react";
import PhysicsRace, { TOTAL_MARBLES } from "./physics-race";
import type { RaceProgress } from "./physics-race";

type Option = { id: string; label: string };
type RankedOption = Option & { probability: number; marbleCount: number };
type Phase = "setup" | "loading" | "ready" | "racing" | "results";

const MAX_OPTIONS = 6;
const COLORS = ["#7354e4", "#f18a45", "#2e9b77", "#e35c79", "#4187d2", "#c29428"];

function probability(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, value) : undefined;
}

function allocateMarbles(options: (Option & { probability: number })[]): RankedOption[] {
  const exactCounts = options.map((option) => option.probability * TOTAL_MARBLES);
  const counts = exactCounts.map(Math.floor);
  let remaining = TOTAL_MARBLES - counts.reduce((sum, count) => sum + count, 0);
  const remainderOrder = exactCounts
    .map((count, index) => ({ index, remainder: count - Math.floor(count) }))
    .sort((a, b) => b.remainder - a.remainder);
  for (let index = 0; index < remaining; index += 1) counts[remainderOrder[index % remainderOrder.length].index] += 1;
  return options.map((option, index) => ({ ...option, marbleCount: counts[index] }))
    .sort((a, b) => b.probability - a.probability);
}

function normalizeProbabilities(options: Option[], answer: Record<string, unknown>): RankedOption[] {
  const raw = answer.probabilities && typeof answer.probabilities === "object"
    ? answer.probabilities as Record<string, unknown>
    : {};
  const values = options.map((option) => probability(raw[option.id]));
  const total = values.reduce<number>((sum, value) => sum + (value ?? 0), 0);

  if (total > 0) {
    return allocateMarbles(options.map((option, index) => ({
      ...option,
      probability: (values[index] ?? 0) / total,
    })));
  }

  const chosenId = typeof answer.choice === "string" ? answer.choice : "";
  const hasChosenOption = options.some((option) => option.id === chosenId);
  const fallback = options.map((option) => ({
    ...option,
    probability: hasChosenOption
      ? option.id === chosenId ? 0.6 : 0.4 / Math.max(1, options.length - 1)
      : 1 / options.length,
  }));
  return allocateMarbles(fallback);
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
  const [raceProgress, setRaceProgress] = useState<RaceProgress>({ launched: 0, settled: 0, elapsedMs: 0, scores: {} });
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
    setRaceProgress({
      launched: 0,
      settled: 0,
      elapsedMs: 0,
      scores: Object.fromEntries(rankedOptions.map((option) => [option.id, 0])),
    });
    setRunId((current) => current + 1);
    setPhase("racing");
  }

  function finishRace(order: string[], scores: Record<string, number>) {
    setFinishOrder(order);
    setRaceProgress((current) => ({ ...current, settled: TOTAL_MARBLES, scores }));
    setPhase("results");
  }

  function startOver() {
    setStateText("");
    setQuestion("");
    setOptions([]);
    setDraftOption("");
    setRankedOptions([]);
    setFinishOrder([]);
    setRaceProgress({ launched: 0, settled: 0, elapsedMs: 0, scores: {} });
    setError("");
    setStep(0);
    optionCounter.current = 0;
    setPhase("setup");
  }

  const winnerId = finishOrder[0];
  const winner = rankedOptions.find((option) => option.id === winnerId);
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
              <p className="race-prompt-help">하나씩 적고 추가해 주세요. Jev의 확률만큼 구슬 팀의 크기가 정해져요.</p>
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
            <p className="race-prompt-kicker">Jev가 확률을 100개의 구슬로 바꿨어요</p>
            <h1 className="race-prompt-title">팀 구슬 배분</h1>
            <p>상황: {stateText}<br />질문: {question}</p>
          </div>
          <div className="race-share-bar" role="img" aria-label="확률에 비례한 구슬 배분">
            {rankedOptions.map((option, index) => (
              <span key={option.id} style={{ width: `${option.marbleCount}%`, background: COLORS[index % COLORS.length] }} title={`${option.label}: ${option.marbleCount}개`}>
                {option.marbleCount >= 9 ? option.marbleCount : ""}
              </span>
            ))}
          </div>
          <ol className="race-start-list">
            {rankedOptions.map((option, index) => (
              <li className="race-start-item" key={option.id}>
                <span className="race-start-rank" style={{ background: COLORS[index % COLORS.length] }}>{index + 1}</span>
                <span className="race-start-name">{option.label}</span>
                <span className="race-start-pct">{(option.probability * 100).toFixed(1)}% → {option.marbleCount}/100개</span>
              </li>
            ))}
          </ol>
          <p className="race-headstart-note"><b>Jev 확률을 100개 구슬로 바로 환산해요.</b> 예를 들어 60%면 60개를 배정합니다. 소수점은 구슬 100개에 맞춰 1% 단위로 나눠요. 모든 구슬은 같은 물리 코스와 0~3점 포켓을 거치며, 실제 우승은 물리 결과에 따라 달라집니다.</p>
          <div className="race-actions">
            <button className="race-secondary" type="button" onClick={goBack}>← 선택지 수정</button>
            <button className="race-primary" type="button" onClick={startRace}>100개 구슬 레이스 시작 <span>🏁</span></button>
          </div>
        </section>
      )}

      {(phase === "racing" || phase === "results") && (
        <section className="race-card-shell race-live-shell" aria-live="polite">
          <div className="race-ready-head">
            <p className="race-prompt-kicker">{phase === "racing" ? "100개 구슬 팀 레이스" : "마지막 구슬이 점수를 얻었어요"}</p>
            <h1 className="race-prompt-title">{phase === "racing" ? "구슬이 점수를 모으는 중" : "이번 레이스 순위"}</h1>
            {phase === "racing" && <p>{raceProgress.launched}/{TOTAL_MARBLES} 출발 · {raceProgress.settled}/{TOTAL_MARBLES} 득점 · {(raceProgress.elapsedMs / 1000).toFixed(1)}초</p>}
          </div>

          <div className="race-share-bar race-share-mini" role="img" aria-label="진행 중인 팀별 구슬 배분 비율">
            {rankedOptions.map((option, index) => <span key={option.id} style={{ width: `${option.marbleCount}%`, background: COLORS[index % COLORS.length] }} title={`${option.label}: ${option.marbleCount}/100개`} />)}
          </div>
          <div className="race-track-frame">
            <PhysicsRace runners={rankedOptions} runId={runId} onProgress={setRaceProgress} onFinish={finishRace} />
          </div>
          <div className="race-legend race-scoreboard" aria-label="선택지별 구슬 수와 누적 점수">
            {rankedOptions.map((option, index) => (
              <div className="race-legend-item" key={option.id}>
                <i className="race-legend-dot" style={{ background: COLORS[index % COLORS.length] }} />
                <div className="race-team-copy"><b>{option.label}</b><small>{option.marbleCount}/100개 · Jev {(option.probability * 100).toFixed(1)}%</small></div>
                <strong>{raceProgress.scores[option.id] ?? 0}<small>점</small></strong>
              </div>
            ))}
          </div>

          {phase === "racing" ? (
            <p className="race-status" role="status">구슬이 코스를 통과하고 있어요…</p>
          ) : (
            <>
              {winner && (
                <div className="race-result-winner">
                  <small>이번 레이스 1위 · {raceProgress.scores[winner.id] ?? 0}점</small>
                  <strong>{winner.label}</strong>
                  <span>Jev가 배분한 구슬 {winner.marbleCount}/100개 · 확률 {Math.round(winner.probability * 100)}%</span>
                </div>
              )}
              <ol className="race-results-list" aria-label="최종 순위">
                {finishOrder.map((id, index) => {
                  const option = rankedOptions.find((runner) => runner.id === id);
                  if (!option) return null;
                  return <li key={id}><b>{index + 1}위</b><span>{option.label}</span><small>{raceProgress.scores[id] ?? 0}점 · {option.marbleCount}/100구슬</small></li>;
                })}
              </ol>
              <div className="race-actions">
                <button className="race-secondary" type="button" onClick={startOver}>처음부터</button>
                <button className="race-primary" type="button" onClick={startRace}>같은 확률로 다시 경주 <span>↻</span></button>
              </div>
            </>
          )}
          <p className="race-disclaimer">Jev 확률은 팀 구슬 수(100개 기준)에 비례해 반영됩니다. 최종 우승은 점수 포켓과 물리 충돌에 따라 달라져요.</p>
        </section>
      )}
    </main>
  );
}
