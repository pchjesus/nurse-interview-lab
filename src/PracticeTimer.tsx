import React, { useEffect, useState } from 'react'

type PracticeQuestion = {
  id: string
  type: '직무' | '인성'
  text: string
  memo: string
  elapsedSec: number
}

const presetQuestions: PracticeQuestion[] = [
  {
    id: 'pq-1',
    type: '직무',
    text: '입원 환자의 혈압이 갑자기 저하되고 의식이 흐려질 때, 가장 먼저 확인하고 취할 간호 중재는 무엇인가요?',
    memo: '',
    elapsedSec: 0,
  },
  {
    id: 'pq-2',
    type: '직무',
    text: '투약 오류를 예방하기 위해 본인이 가장 중요하게 생각하는 확인 절차와 그 이유를 설명해 주세요.',
    memo: '',
    elapsedSec: 0,
  },
  {
    id: 'pq-3',
    type: '인성',
    text: '실습이나 팀 활동 중 동료와 의견 충돌이 있었을 때, 어떻게 소통하고 해결했는지 구체적으로 말씀해 주세요.',
    memo: '',
    elapsedSec: 0,
  },
]

function formatSec(sec: number): string {
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export type PracticeExportPayload = {
  text: string
  questionTypes: ('직무' | '인성')[]
}

type Props = {
  onSendToDraft: (payload: PracticeExportPayload) => void
  notify: (text: string) => void
}

const timerDraftKey = 'nurse-interview-lab-practice-timer-draft'

function loadTimerDraft(): { questions: PracticeQuestion[]; activeIdx: number; limitSec: number } | null {
  try {
    const raw = sessionStorage.getItem(timerDraftKey)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed?.questions) && parsed.questions.length > 0) return parsed
  } catch {
    // ignore storage errors
  }
  return null
}

export default function PracticeTimer({ onSendToDraft, notify }: Props) {
  const initial = loadTimerDraft()
  const [questions, setQuestions] = useState<PracticeQuestion[]>(initial?.questions || presetQuestions)
  const [activeIdx, setActiveIdx] = useState(initial?.activeIdx || 0)
  const [limitSec, setLimitSec] = useState<number>(initial?.limitSec ?? 90)
  const [running, setRunning] = useState(false)
  const [newText, setNewText] = useState('')
  const [newType, setNewType] = useState<'직무' | '인성'>('직무')

  useEffect(() => {
    try {
      sessionStorage.setItem(timerDraftKey, JSON.stringify({ questions, activeIdx, limitSec }))
    } catch {
      // ignore storage errors
    }
  }, [questions, activeIdx, limitSec])

  const active = questions[activeIdx] || questions[0]

  useEffect(() => {
    if (!running || !active) return
    const timer = window.setInterval(() => {
      setQuestions(prev =>
        prev.map((q, i) => (i === activeIdx ? { ...q, elapsedSec: q.elapsedSec + 1 } : q)),
      )
    }, 1000)
    return () => clearInterval(timer)
  }, [running, activeIdx, active])

  function addQuestion() {
    if (!newText.trim()) {
      notify('추가할 질문 내용을 입력하세요.')
      return
    }
    const next: PracticeQuestion = {
      id: `pq-${Date.now()}`,
      type: newType,
      text: newText.trim(),
      memo: '',
      elapsedSec: 0,
    }
    setQuestions(prev => [...prev, next])
    setActiveIdx(questions.length)
    setNewText('')
  }

  function resetCurrentTimer() {
    setRunning(false)
    setQuestions(prev =>
      prev.map((q, i) => (i === activeIdx ? { ...q, elapsedSec: 0 } : q)),
    )
  }

  function exportToDraft() {
    const selected = questions.filter(q => q.memo.trim() || q.elapsedSec > 0)
    if (selected.length === 0) {
      notify('초안으로 보낼 연습 메모나 타이머 기록이 없습니다.')
      return
    }
    const blocks = selected.map(q => {
      const answerBody =
        q.memo.trim() || `(메모 없음 · 연습 타이머 ${formatSec(q.elapsedSec)})`
      return `면접관: ${q.text}\n응시자: ${answerBody}`
    })
    setRunning(false)
    onSendToDraft({
      text: blocks.join('\n\n'),
      questionTypes: selected.map(q => q.type),
    })
  }

  const pct =
    limitSec > 0 && active ? Math.min(100, Math.round((active.elapsedSec / limitSec) * 100)) : 0
  const overLimit = limitSec > 0 && active && active.elapsedSec > limitSec

  return (
    <div className="panel-enter">
      <div className="page-head">
        <div>
          <h1>모의연습 타이머</h1>
          <p className="page-sub">
            질문별 답변 시간을 측정하고 핵심 메모를 남긴 뒤, 초안 작업실로 바로 넘길 수 있습니다.
          </p>
        </div>
        <button className="primary" onClick={exportToDraft}>
          연습 메모 → 초안 작업실로 보내기
        </button>
      </div>

      <div className="two-col">
        <section className="card">
          <h2>질문 목록 ({questions.length}개)</h2>
          <div className="list-card" style={{ marginBottom: 14 }}>
            {questions.map((q, idx) => (
              <div
                className="row"
                key={q.id}
                style={{
                  background: idx === activeIdx ? 'var(--primary-soft)' : undefined,
                  padding: '10px 14px',
                }}
              >
                <div className="row-main">
                  <button
                    className="link"
                    style={{ fontSize: '0.9rem' }}
                    onClick={() => {
                      setRunning(false)
                      setActiveIdx(idx)
                    }}
                  >
                    Q{idx + 1}. {q.text}
                  </button>
                  <div className="row-meta">
                    <span className={q.type === '직무' ? 'badge job' : 'badge personality'}>
                      {q.type}
                    </span>
                    <span>경과 {formatSec(q.elapsedSec)}</span>
                    {q.memo.trim() && <span className="badge verified">메모 있음</span>}
                  </div>
                </div>
                {questions.length > 1 && (
                  <button
                    className="small ghost"
                    aria-label={`질문 ${idx + 1} 삭제`}
                    onClick={() => {
                      setRunning(false)
                      setQuestions(prev => prev.filter((_, i) => i !== idx))
                      setActiveIdx(curr => Math.max(0, Math.min(curr, questions.length - 2)))
                    }}
                  >
                    삭제
                  </button>
                )}
              </div>
            ))}
          </div>

          <h3>새 질문 추가</h3>
          <div className="controls" style={{ marginBottom: 0 }}>
            <label style={{ flex: '1 1 100px' }}>
              유형
              <select
                value={newType}
                onChange={e => setNewType(e.target.value as '직무' | '인성')}
              >
                <option value="직무">직무</option>
                <option value="인성">인성</option>
              </select>
            </label>
            <label style={{ flex: '3 1 200px' }}>
              질문 내용
              <input
                value={newText}
                onChange={e => setNewText(e.target.value)}
                placeholder="연습할 질문을 입력하세요"
              />
            </label>
            <button onClick={addQuestion}>추가</button>
          </div>
        </section>

        {active && (
          <section className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8 }}>
              <span className={active.type === '직무' ? 'badge job' : 'badge personality'}>
                {active.type} 질문 · Q{activeIdx + 1}
              </span>
              <label style={{ margin: 0, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span>목표 시간</span>
                <select
                  style={{ width: 'auto', margin: 0, padding: '4px 8px' }}
                  value={limitSec}
                  onChange={e => setLimitSec(Number(e.target.value))}
                >
                  <option value={60}>60초</option>
                  <option value={90}>90초</option>
                  <option value={120}>120초</option>
                  <option value={0}>제한 없음</option>
                </select>
              </label>
            </div>

            <h2 style={{ marginTop: 6 }}>{active.text}</h2>

            <div className="timer-display" role="timer" aria-live="off">
              <strong className={overLimit ? 'is-over' : ''}>
                {formatSec(active.elapsedSec)}
              </strong>
              <span>
                {limitSec > 0
                  ? overLimit
                    ? `목표 ${formatSec(limitSec)} 초과`
                    : `목표 ${formatSec(limitSec)} (${pct}%)`
                  : '자유 측정'}
              </span>
            </div>

            {limitSec > 0 && (
              <progress
                className={`timer-progress ${overLimit ? 'is-over' : ''}`}
                max={limitSec}
                value={Math.min(active.elapsedSec, limitSec)}
                aria-label="답변 경과 시간"
              />
            )}

            <div className="btn-group" style={{ margin: '14px 0' }}>
              <button
                className="primary"
                onClick={() => setRunning(v => !v)}
              >
                {running ? '일시정지' : '타이머 시작'}
              </button>
              <button onClick={resetCurrentTimer}>초기화</button>
              <button
                className="small"
                disabled={activeIdx >= questions.length - 1}
                onClick={() => {
                  setRunning(false)
                  setActiveIdx(i => Math.min(questions.length - 1, i + 1))
                }}
              >
                다음 질문 →
              </button>
            </div>

            <label>
              답변 핵심 메모 (키워드 · 자가 점검)
              <textarea
                rows={5}
                value={active.memo}
                onChange={e =>
                  setQuestions(prev =>
                    prev.map((q, i) => (i === activeIdx ? { ...q, memo: e.target.value } : q)),
                  )
                }
                placeholder="답변하면서 강조한 내용이나 놓친 근거를 간단히 적어두세요..."
              />
            </label>
          </section>
        )}
      </div>
    </div>
  )
}
