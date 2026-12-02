import React, { useEffect, useState } from 'react'
import { download, reportSchema, type Data, type Report } from './model'
import {
  buildChatGptPrompt,
  draftToReport11,
  parseClovaText,
  sampleClovaText,
  type DraftQuestion,
  type DraftSession,
  type DraftSpeaker,
  type DraftUtterance,
} from './clova'
import type { PracticeExportPayload } from './PracticeTimer'

type Props = {
  people: Data['people']
  onImportDraft: (report: Report, speakerLinks: Record<string, string>) => void
  notify: (text: string) => void
  initialPayload?: PracticeExportPayload | null
  onConsumeInitialPayload?: () => void
}

function defaultLinksFor(speakers: DraftSpeaker[], people: Data['people']): Record<string, string> {
  const result: Record<string, string> = {}
  for (const s of speakers) {
    if (s.role === '면접관') {
      result[s.participantId] = 'none'
      continue
    }
    const matches = people.filter(p => p.name.trim() === s.name.trim())
    result[s.participantId] = matches.length === 1 ? matches[0].personId : 'new'
  }
  return result
}

const draftStorageKey = 'nurse-interview-lab-clova-draft'

function loadClovaDraft(): {
  rawText: string
  parsedOnce: boolean
  reportId: string
  session: DraftSession
  speakers: DraftSpeaker[]
  speakerLinks: Record<string, string>
  questions: DraftQuestion[]
  utterances: DraftUtterance[]
} | null {
  try {
    const raw = sessionStorage.getItem(draftStorageKey)
    if (!raw) return null
    return JSON.parse(raw)
  } catch {
    return null
  }
}

export default function DraftWorkspace({
  people,
  onImportDraft,
  notify,
  initialPayload,
  onConsumeInitialPayload,
}: Props) {
  const saved = loadClovaDraft()
  const [rawText, setRawText] = useState(saved?.rawText || '')
  const [parsedOnce, setParsedOnce] = useState(saved?.parsedOnce || false)
  const [reportId, setReportId] = useState(
    () =>
      saved?.reportId ||
      `clova-${new Date().toISOString().slice(0, 10)}-${Math.random().toString(36).slice(2, 6)}`,
  )
  const [session, setSession] = useState<DraftSession>(
    saved?.session || {
      date: new Date().toISOString().slice(0, 10),
      type: '혼합',
      hospital: '',
      title: '',
    },
  )
  const [speakers, setSpeakers] = useState<DraftSpeaker[]>(saved?.speakers || [])
  const [speakerLinks, setSpeakerLinks] = useState<Record<string, string>>(saved?.speakerLinks || {})
  const [questions, setQuestions] = useState<DraftQuestion[]>(saved?.questions || [])
  const [utterances, setUtterances] = useState<DraftUtterance[]>(saved?.utterances || [])
  const [copiedPrompt, setCopiedPrompt] = useState(false)
  const [showPromptPreview, setShowPromptPreview] = useState(false)

  useEffect(() => {
    try {
      sessionStorage.setItem(
        draftStorageKey,
        JSON.stringify({
          rawText,
          parsedOnce,
          reportId,
          session,
          speakers,
          speakerLinks,
          questions,
          utterances,
        }),
      )
    } catch {
      // ignore storage errors
    }
  }, [rawText, parsedOnce, reportId, session, speakers, speakerLinks, questions, utterances])

  useEffect(() => {
    if (initialPayload) {
      setRawText(initialPayload.text)
      const result = parseClovaText(initialPayload.text)
      if (result.utterances.length > 0) {
        const typedQuestions = result.questions.map((q, idx) => ({
          ...q,
          type: initialPayload.questionTypes[idx] || q.type,
        }))
        setSpeakers(result.speakers)
        setSpeakerLinks(defaultLinksFor(result.speakers, people))
        setQuestions(typedQuestions)
        setUtterances(result.utterances)
        setParsedOnce(true)
        setCopiedPrompt(false)
      }
      onConsumeInitialPayload?.()
    }
  }, [initialPayload, onConsumeInitialPayload, people])

  function handleParse(textToParse = rawText) {
    if (!textToParse.trim()) {
      notify('CLOVA Note에서 복사한 전사 텍스트를 먼저 붙여넣으세요.')
      return
    }
    const result = parseClovaText(textToParse)
    if (result.utterances.length === 0) {
      notify('인식된 발언이 없습니다. 줄바꿈 형식을 확인하세요.')
      return
    }
    setSpeakers(result.speakers)
    setSpeakerLinks(defaultLinksFor(result.speakers, people))
    setQuestions(result.questions)
    setUtterances(result.utterances)
    setParsedOnce(true)
    setCopiedPrompt(false)
    notify(`화자 ${result.speakers.length}명, 질문 ${result.questions.length}개, 발언 ${result.utterances.length}건을 정리했습니다.`)
  }

  function loadSample() {
    setRawText(sampleClovaText)
    handleParse(sampleClovaText)
  }

  function splitAsNewQuestion(utteranceIndex: number) {
    const target = utterances[utteranceIndex]
    const nextQId = `q${questions.length + 1}`
    const newQ: DraftQuestion = {
      questionId: nextQId,
      text: target.text.replace(/\s+/g, ' ').trim(),
      type: '미분류',
    }
    setQuestions(prev => [...prev, newQ])
    setUtterances(prev =>
      prev.map((u, idx) => (idx >= utteranceIndex ? { ...u, questionId: nextQId } : u)),
    )
  }

  function buildValidatedReport(): Report | null {
    try {
      const report = draftToReport11({
        reportId,
        session,
        speakers,
        questions,
        utterances,
      })
      return reportSchema.parse(report)
    } catch (e) {
      notify('초안 검증 실패: ' + (e instanceof Error ? e.message : String(e)))
      return null
    }
  }

  async function copyPrompt() {
    const report = buildValidatedReport()
    if (!report) return
    const prompt = buildChatGptPrompt(report)
    try {
      await navigator.clipboard.writeText(prompt)
      setCopiedPrompt(true)
      notify('ChatGPT 분석 요청문을 클립보드에 복사했습니다.')
    } catch {
      setShowPromptPreview(true)
      notify('자동 복사가 차단되어 아래 요청문 미리보기를 열었습니다. 직접 복사하세요.')
    }
  }

  function downloadDraftJson() {
    const report = buildValidatedReport()
    if (!report) return
    download(report, session.title.trim() || `전사초안-${session.date}`)
  }

  function saveToRecords() {
    const report = buildValidatedReport()
    if (!report) return
    onImportDraft(report, speakerLinks)
    setReportId(`clova-${new Date().toISOString().slice(0, 10)}-${Math.random().toString(36).slice(2, 6)}`)
  }

  const currentPrompt =
    parsedOnce && speakers.length > 0
      ? buildChatGptPrompt(
          draftToReport11({ reportId, session, speakers, questions, utterances }),
        )
      : ''

  return (
    <>
      <div className="page-head">
        <div>
          <h1>초안 작업실</h1>
          <p className="page-sub">
            CLOVA Note 전사본을 붙여넣어 화자·질문을 정리하고, ChatGPT 분석용 요청문을 한 번에
            만듭니다.
          </p>
        </div>
        <button className="small" onClick={loadSample}>
          가상 CLOVA 예시 넣기
        </button>
      </div>

      <section className="card">
        <div className="step-header">
          <span className="step-badge">1단계</span>
          <h2 style={{ margin: 0 }}>CLOVA Note 전사본 붙여넣기</h2>
        </div>
        <p style={{ fontSize: '0.88rem', color: 'var(--text-secondary)', marginTop: 6 }}>
          지원 형식: <code>참석자 1 00:05</code> + 다음 줄 발언, 또는 <code>홍길동 (00:12): 발언</code>.
          초안은 브라우저 메모리에만 머뭅니다.
        </p>
        <label>
          전사 텍스트
          <textarea
            rows={7}
            value={rawText}
            onChange={e => setRawText(e.target.value)}
            placeholder="CLOVA Note에서 복사한 텍스트를 여기에 붙여넣으세요..."
          />
        </label>
        <div className="btn-group">
          <button className="primary" onClick={() => handleParse(rawText)}>
            전사본 자동 정리
          </button>
          {rawText && (
            <button
              className="small"
              onClick={() => {
                setRawText('')
                setParsedOnce(false)
                setSpeakers([])
                setQuestions([])
                setUtterances([])
              }}
            >
              초기화
            </button>
          )}
        </div>
      </section>

      {parsedOnce && (
        <>
          <section className="card">
            <div className="step-header">
              <span className="step-badge">2단계</span>
              <h2 style={{ margin: 0 }}>면접 정보 · 화자 · 질문 정리</h2>
            </div>

            <div className="controls" style={{ marginTop: 12 }}>
              <label>
                면접 날짜
                <input
                  type="date"
                  value={session.date}
                  onChange={e => setSession({ ...session, date: e.target.value })}
                />
              </label>
              <label>
                면접 유형
                <select
                  value={session.type}
                  onChange={e =>
                    setSession({
                      ...session,
                      type: e.target.value as DraftSession['type'],
                    })
                  }
                >
                  <option value="혼합">혼합</option>
                  <option value="직무">직무</option>
                  <option value="인성">인성</option>
                </select>
              </label>
              <label>
                지원 병원
                <input
                  value={session.hospital}
                  onChange={e => setSession({ ...session, hospital: e.target.value })}
                  placeholder="예: 가상대학병원"
                />
              </label>
              <label>
                면접 제목 (선택)
                <input
                  value={session.title}
                  onChange={e => setSession({ ...session, title: e.target.value })}
                  placeholder="예: 1차 스터디 모의면접"
                />
              </label>
            </div>

            <h3>화자 역할 지정 ({speakers.length}명)</h3>
            <div className="mapping-grid" style={{ marginBottom: 18 }}>
              {speakers.map((s, idx) => (
                <div className="inline-editor" key={s.participantId} style={{ margin: 0 }}>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: 4 }}>
                    원본 화자: <strong>{s.rawName}</strong> ({s.participantId})
                  </div>
                  <label>
                    표시 이름
                    <input
                      value={s.name}
                      onChange={e =>
                        setSpeakers(prev =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, name: e.target.value } : item,
                          ),
                        )
                      }
                    />
                  </label>
                  <label>
                    역할
                    <select
                      value={s.role}
                      onChange={e => {
                        const nextRole = e.target.value as DraftSpeaker['role']
                        setSpeakers(prev =>
                          prev.map((item, i) => (i === idx ? { ...item, role: nextRole } : item)),
                        )
                        if (nextRole === '면접관') {
                          setSpeakerLinks(prev => ({ ...prev, [s.participantId]: 'none' }))
                        }
                      }}
                    >
                      <option value="면접관">면접관</option>
                      <option value="응시자">응시자</option>
                      <option value="미확인">미확인</option>
                    </select>
                  </label>
                  <label>
                    사람 연결
                    <select
                      value={speakerLinks[s.participantId] || (s.role === '면접관' ? 'none' : 'new')}
                      onChange={e =>
                        setSpeakerLinks(prev => ({
                          ...prev,
                          [s.participantId]: e.target.value,
                        }))
                      }
                    >
                      <option value="new">새 사람 등록</option>
                      <option value="none">연결하지 않음</option>
                      {people.map(p => (
                        <option key={p.personId} value={p.personId}>
                          {p.name} {p.alias && `(${p.alias})`} · {p.personId.slice(0, 8)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              ))}
            </div>

            <h3>질문 목록 ({questions.length}개)</h3>
            <div className="list-card" style={{ marginBottom: 18 }}>
              {questions.map((q, idx) => (
                <div className="row" key={q.questionId} style={{ alignItems: 'flex-end' }}>
                  <div className="controls" style={{ margin: 0, width: '100%' }}>
                    <label style={{ flex: '3 1 260px' }}>
                      질문 {idx + 1} ({q.questionId})
                      <input
                        value={q.text}
                        onChange={e =>
                          setQuestions(prev =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, text: e.target.value } : item,
                            ),
                          )
                        }
                      />
                    </label>
                    <label style={{ flex: '1 1 120px' }}>
                      유형
                      <select
                        value={q.type}
                        onChange={e =>
                          setQuestions(prev =>
                            prev.map((item, i) =>
                              i === idx
                                ? { ...item, type: e.target.value as DraftQuestion['type'] }
                                : item,
                            ),
                          )
                        }
                      >
                        <option value="미분류">미분류</option>
                        <option value="직무">직무</option>
                        <option value="인성">인성</option>
                      </select>
                    </label>
                  </div>
                </div>
              ))}
            </div>

            <h3>발언 확인 및 질문 연결 ({utterances.length}건)</h3>
            <div className="transcript-group" style={{ marginTop: 8 }}>
              {utterances.map((u, idx) => {
                const sp = speakers.find(s => s.rawName === u.rawSpeaker)
                const isInterviewer = sp?.role === '면접관'
                return (
                  <div
                    className={`utterance ${isInterviewer ? 'is-interviewer' : ''}`}
                    key={u.utteranceId}
                  >
                    <div className="speaker">
                      <strong>{sp?.name || u.rawSpeaker}</strong>
                      <span>
                        {sp?.role || '미확인'}
                        {u.startTime ? ` · ${u.startTime}` : ''}
                      </span>
                      <div style={{ marginTop: 6 }}>
                        <button
                          className="small"
                          type="button"
                          onClick={() => splitAsNewQuestion(idx)}
                        >
                          + 새 질문으로 분리
                        </button>
                      </div>
                    </div>
                    <div>
                      <div className="inline-editor-grid">
                        <label style={{ margin: 0 }}>
                          화자
                          <select
                            value={u.rawSpeaker}
                            onChange={e =>
                              setUtterances(prev =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, rawSpeaker: e.target.value } : item,
                                ),
                              )
                            }
                          >
                            {speakers.map(s => (
                              <option key={s.participantId} value={s.rawName}>
                                {s.name} ({s.role})
                              </option>
                            ))}
                          </select>
                        </label>
                        <label style={{ margin: 0 }}>
                          연결 질문
                          <select
                            value={u.questionId}
                            onChange={e =>
                              setUtterances(prev =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, questionId: e.target.value } : item,
                                ),
                              )
                            }
                          >
                            <option value="">질문 미연결</option>
                            {questions.map((q, qi) => (
                              <option key={q.questionId} value={q.questionId}>
                                Q{qi + 1}. {q.text.slice(0, 32)}
                                {q.text.length > 32 ? '…' : ''}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <label style={{ marginTop: 8 }}>
                        발언 내용
                        <textarea
                          rows={2}
                          value={u.text}
                          onChange={e =>
                            setUtterances(prev =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, text: e.target.value } : item,
                              ),
                            )
                          }
                        />
                      </label>
                      <label
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          margin: '2px 0 0',
                          cursor: 'pointer',
                        }}
                      >
                        <input
                          type="checkbox"
                          style={{ width: 'auto', margin: 0 }}
                          checked={u.unclear}
                          onChange={e =>
                            setUtterances(prev =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, unclear: e.target.checked } : item,
                              ),
                            )
                          }
                        />
                        <span>불명확한 발언으로 표시</span>
                      </label>
                    </div>
                  </div>
                )
              })}
            </div>
          </section>

          <section className="card">
            <div className="step-header">
              <span className="step-badge">3단계</span>
              <h2 style={{ margin: 0 }}>ChatGPT 분석 요청 또는 바로 저장</h2>
            </div>
            <p style={{ fontSize: '0.88rem', color: 'var(--text-secondary)', marginTop: 6 }}>
              분석 요청문을 복사해 별도 ChatGPT 대화에 붙여넣으면 규격 1.1 JSON 결과를 얻을 수
              있습니다. 결과가 나오면 <strong>면접 기록 → 보고서 가져오기</strong>에서 불러오세요.
            </p>
            <div className="btn-group">
              <button className="primary" onClick={() => void copyPrompt()}>
                {copiedPrompt ? '✓ ChatGPT 요청문 복사됨' : 'ChatGPT 분석 요청문 복사'}
              </button>
              <button onClick={downloadDraftJson}>초안 JSON 1.1 다운로드</button>
              <button onClick={saveToRecords}>전사본만 면접 기록에 바로 저장</button>
              <button className="small" onClick={() => setShowPromptPreview(v => !v)}>
                {showPromptPreview ? '요청문 미리보기 닫기' : '요청문 미리보기'}
              </button>
            </div>
            {showPromptPreview && (
              <pre style={{ marginTop: 12, maxHeight: 320, overflow: 'auto', fontSize: '0.82rem' }}>
                {currentPrompt}
              </pre>
            )}
          </section>
        </>
      )}
    </>
  )
}
