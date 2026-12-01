import Link from "next/link";

export default function Home() {
  return (
    <main className="game-hub">
      <header className="hub-topbar">
        <Link className="brand" href="/" aria-label="인생은 객관식 홈">
          <span className="brand-mark">객</span><span>인생은 객관식</span>
        </Link>
        <span className="hub-online"><i /> 초대된 플레이어</span>
      </header>

      <section className="hub-hero">
        <span className="step-label">JEV GAME ROOM</span>
        <h1>오늘은 어떤 게임을<br /><em>해볼까요?</em></h1>
        <p>상황을 들려주면 Jev가 확률로 답하고, 게임은 그 답에서 시작돼요.</p>
      </section>

      <section className="game-grid" aria-label="게임 선택">
        <Link className="game-card race-card" href="/games/choice-race">
          <div className="game-card-top"><span className="game-icon race-icon">🏁</span><span className="game-badge">NEW GAME</span></div>
          <span className="game-category">CHOICE · PHYSICS RACE</span>
          <h2>확률 레이스</h2>
          <p>Jev가 선택지별 확률을 매기면, 구슬들이 실제 물리 시뮬레이션으로 결승선을 향해 달려요.</p>
          <span className="game-card-cta">경주 만들기 <b>→</b></span>
          <div className="race-card-orbit orbit-one" /><div className="race-card-orbit orbit-two" />
        </Link>

        <Link className="game-card playground-card" href="/playground">
          <div className="game-card-top"><span className="game-icon playground-icon">✳</span><span className="game-badge quiet-badge">OPEN PLAY</span></div>
          <span className="game-category">JEV · PLAYGROUND</span>
          <h2>Playground</h2>
          <p>Choice, 예/아니오, 점수, 이미지 질문을 직접 만들고 Jev의 판단을 살펴봐요.</p>
          <span className="game-card-cta">직접 만들어보기 <b>→</b></span>
          <div className="playground-orbit">JEV</div>
        </Link>
      </section>

      <section className="hub-howto" aria-label="확률 레이스 안내">
        <span className="howto-spark">✦</span>
        <p><b>처음이라면 확률 레이스부터!</b> 상황과 질문, 선택지를 하나씩 입력하면 바로 시작할 수 있어요.</p>
      </section>

      <footer className="hub-footer">Jev의 확률은 판단의 힌트예요. 결승선은 물리가 정합니다.</footer>
    </main>
  );
}
