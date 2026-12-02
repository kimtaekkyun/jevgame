"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import type { FormEvent } from "react";
import PhysicsDrop from "./physics-race";
import RouletteGame from "./roulette-game";

type Option = { id: string; label: string };
type RankedOption = Option & { probability: number };
type Phase = "setup" | "loading" | "chooseGame" | "drop" | "roulette" | "results";
type GameMode = "drop" | "roulette";

const MAX_OPTIONS = 6;
const COLORS = ["#7354e4", "#f18a45", "#2e9b77", "#e35c79", "#4187d2", "#c29428"];

function probability(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, value) : undefined;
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

export default function ChoiceRacePage() {
  const [phase, setPhase] = useState<Phase>("setup");
  const [step, setStep] = useState(0);
  const [stateText, setStateText] = useState("");
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState<Option[]>([]);
  const [draftOption, setDraftOption] = useState("");
  const [rankedOptions, setRankedOptions] = useState<RankedOption[]>([]);
  const [selectedGame, setSelectedGame] = useState<GameMode | null>(null);
  const [gameStarted, setGameStarted] = useState(false);
  const [winnerId, setWinnerId] = useState<string | null>(null);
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
    if (phase === "chooseGame") {
      setPhase("setup");
      setStep(2);
      setError("");
      return;
    }
    if ((phase === "setup" || phase === "loading") && step > 0) {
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
      setSelectedGame(null);
      setWinnerId(null);
      setPhase("chooseGame");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "요청 중 문제가 생겼어요.");
      setPhase("setup");
      setStep(2);
    }
  }

  function openGame(game: GameMode) {
    setSelectedGame(game);
    setWinnerId(null);
    setGameStarted(false);
    setRunId((current) => current + 1);
    setPhase(game);
  }

  function replayGame() {
    if (!selectedGame) return;
    setWinnerId(null);
    setGameStarted(false);
    setRunId((current) => current + 1);
    setPhase(selectedGame);
  }

  function chooseAnotherGame() {
    setSelectedGame(null);
    setWinnerId(null);
    setGameStarted(false);
    setPhase("chooseGame");
  }

  function finishGame(id: string) {
    setWinnerId(id);
    setPhase("results");
  }

  function startOver() {
    setStateText("");
    setQuestion("");
    setOptions([]);
    setDraftOption("");
    setRankedOptions([]);
    setSelectedGame(null);
    setGameStarted(false);
    setWinnerId(null);
    setError("");
    setStep(0);
    optionCounter.current = 0;
    setPhase("setup");
  }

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
              <p className="race-prompt-help">하나씩 적어주세요. 각 선택지가 차지할 경기장 면적은 Jev 확률대로 정해져요.</p>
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
                {phase === "loading" ? "Jev가 확률을 계산하는 중…" : <>Jev에게 묻고 면적 확인 <span>→</span></>}
              </button>
            )}
          </div>
        </section>
      )}

      {phase === "chooseGame" && (
        <section className="race-card-shell">
          <div className="race-ready-head">
            <p className="race-prompt-kicker">Jev가 먼저 판단했어요</p>
            <h1 className="race-prompt-title">어떤 게임으로 확인할까요?</h1>
            <p>Jev의 1순위: <b>{rankedOptions[0]?.label}</b> · {Math.round((rankedOptions[0]?.probability ?? 0) * 100)}%</p>
          </div>
          <div className="race-share-bar" role="img" aria-label="선택지별 Jev 확률">
            {rankedOptions.map((option, index) => (
              <span key={option.id} style={{ width: `${option.probability * 100}%`, background: COLORS[index % COLORS.length] }} title={`${option.label}: ${(option.probability * 100).toFixed(1)}%`}>
                {option.probability >= 0.09 ? `${Math.round(option.probability * 100)}%` : ""}
              </span>
            ))}
          </div>
          <ol className="race-start-list">
            {rankedOptions.map((option, index) => (
              <li className="race-start-item" key={option.id}>
                <span className="race-start-rank" style={{ background: COLORS[index % COLORS.length] }}>{index + 1}</span>
                <span className="race-start-name">{option.label}</span>
                <span className="race-start-pct">{(option.probability * 100).toFixed(1)}%</span>
              </li>
            ))}
          </ol>
          <p className="race-prompt-kicker race-mode-kicker">이 확률로 플레이하기</p>
          <div className="race-mode-grid" role="group" aria-label="게임 선택">
            <button className="race-mode-option" type="button" onClick={() => openGame("drop")}>
              <span>🔮</span><b>구슬 하나 떨어뜨리기</b><small>매번 무작위 위치에서 출발해 규칙적인 범퍼 코스를 지나가요.</small>
            </button>
            <button className="race-mode-option" type="button" onClick={() => openGame("roulette")}>
              <span>🎡</span><b>확률 룰렛</b><small>버튼을 누르면 확률 크기만큼 나뉜 룰렛이 돌아요.</small>
            </button>
          </div>
          <div className="race-actions">
            <button className="race-secondary" type="button" onClick={goBack}>← 선택지 수정</button>
          </div>
        </section>
      )}

      {(phase === "drop" || phase === "roulette" || phase === "results") && selectedGame && (
        <section className="race-card-shell race-live-shell">
          <div className="race-ready-head">
            <p className="race-prompt-kicker">{phase === "results" ? "Jev 확률 게임 결과" : selectedGame === "drop" ? "PHYSICS DROP" : "PROBABILITY ROULETTE"}</p>
            <h1 className="race-prompt-title">{phase === "results" ? `이번 결과: ${winner?.label ?? "—"}` : selectedGame === "drop" ? gameStarted ? "구슬이 어디로 떨어질까요?" : "구슬이 출발할 준비를 했어요" : gameStarted ? "룰렛이 어디에 멈출까요?" : "룰렛을 돌릴 준비가 됐어요"}</h1>
            {phase !== "results" && <p>{selectedGame === "drop" ? gameStarted ? "구슬이 범퍼에 튕기며 바닥 영역을 향해 가요." : "출발 위치는 무작위예요. 준비되면 구슬을 떨어뜨리세요." : gameStarted ? "룰렛이 무작위 세기로 회전하고 있어요." : "돌리는 힘은 자동으로 정해져요. 버튼을 눌러 룰렛을 돌리세요."}</p>}
          </div>

          {phase !== "results" && !gameStarted && <button className="race-game-back" type="button" onClick={chooseAnotherGame}>← 게임 방식 바꾸기</button>}

          {phase === "results" && winner && (
            <div className="race-result-inline">
              <strong>{selectedGame === "drop" ? `구슬이 ${winner.label}에 착지!` : `룰렛 결과는 ${winner.label}!`}</strong>
              <p>Jev가 준 확률 {Math.round(winner.probability * 100)}% · {winner.id === rankedOptions[0]?.id ? "1순위가 운까지 잡았어요!" : "작은 확률을 뚫은 대역전!"}</p>
            </div>
          )}

          <div className="race-share-bar race-share-mini" role="img" aria-label="선택지별 면적과 룰렛 확률">
            {rankedOptions.map((option, index) => <span key={option.id} style={{ width: `${option.probability * 100}%`, background: COLORS[index % COLORS.length] }} title={`${option.label}: ${(option.probability * 100).toFixed(1)}%`} />)}
          </div>

          <div className="race-track-frame">
            {selectedGame === "drop" && (phase === "drop" || phase === "results") && (
              <PhysicsDrop key={`drop-${runId}`} options={rankedOptions} runId={runId} onStart={() => setGameStarted(true)} onFinish={finishGame} />
            )}
            {selectedGame === "roulette" && (phase === "roulette" || phase === "results") && (
              <RouletteGame key={`roulette-${runId}`} options={rankedOptions} runId={runId} onStart={() => setGameStarted(true)} onFinish={finishGame} />
            )}
          </div>

          {phase === "results" ? (
            <div className="race-actions">
              <button className="race-secondary" type="button" onClick={chooseAnotherGame}>다른 게임 선택</button>
              <button className="race-primary" type="button" onClick={replayGame}>같은 게임 다시 하기 <span>↻</span></button>
            </div>
          ) : !gameStarted ? (
            <p className="race-status" role="status">{selectedGame === "drop" ? "구슬 위치는 매번 무작위로 바뀌어요." : "회전 세기도 매번 무작위로 정해져요."}</p>
          ) : null}
          <p className="race-disclaimer">바닥 면적과 룰렛 칸은 Jev 확률에 비례해요. 한 번의 게임 결과는 랜덤하게 달라질 수 있습니다.</p>
        </section>
      )}
    </main>
  );
}
