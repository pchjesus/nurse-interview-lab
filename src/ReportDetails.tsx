import React, { useEffect, useRef, useState } from 'react'
import { type Data, type Entry, migrateEdits, download } from './model'
import {
  effectiveTranscript,
  participantFeedback,
  sourcesFor,
  evaluationGroups,
  sourceDescription,
  textValue,
} from './feedback'

export type DetailTab = 'feedback' | 'transcript' | 'overview'

type Props = {
  entry: Entry
  update: (entry: Entry) => void
  notify: (text: string) => void
  participantFilter?: string[]
  people?: Data['people']
  forcedTab?: DetailTab | null
  onTabChange?: (tab: DetailTab) => void
}

function groupTone(label: string): string {
  if (label === '잘한 점') return 'is-strength'
  if (label === '부족한 점' || label === '개선 방향') return 'is-weakness'
  if (label.startsWith('개선 답변')) return 'is-improved'
  return ''
}

function typeBadgeClass(type: unknown): string {
  if (type === '직무') return 'badge job'
  if (type === '인성') return 'badge personality'
  return 'badge'
}

export default function ReportDetails({
  entry,
  update,
  notify,
  participantFilter,
  people = [],
  forcedTab = null,
  onTabChange,
}: Props) {
  const [subTab, setSubTab] = useState<DetailTab>('feedback')
  const [selectedParticipant, setSelectedParticipant] = useState<string>('all')
  const [pdfBusy, setPdfBusy] = useState(false)
  const [transcriptView, setTranscriptView] = useState<'question' | 'chronological'>('question')
  const [editingIndex, setEditingIndex] = useState<number | null>(null)
  const [editDraft, setEditDraft] = useState({ text: '', participantId: '', questionId: '' })
  const [connectingIndex, setConnectingIndex] = useState<string | null>(null)
  const [connectTargetId, setConnectTargetId] = useState('')
  const [highlightedUid, setHighlightedUid] = useState<string | null>(null)
  const pdfLock = useRef(false)

  useEffect(() => {
    if (forcedTab) setSubTab(forcedTab)
  }, [forcedTab])

  useEffect(() => {
    setSelectedParticipant('all')
    setEditingIndex(null)
    setConnectingIndex(null)
    setHighlightedUid(null)
  }, [entry.report.reportId])

  const migrated = migrateEdits(entry)
  const orphanEdits = Object.entries(entry.transcriptEditsById || {}).filter(
    ([id]) => entry.report.transcript.filter(t => t.utteranceId === id).length !== 1,
  )
  const legacyEdits = Object.entries(migrated.transcriptEdits || {})
  const report = entry.report
  const transcript = effectiveTranscript(entry)
  const participants = report.participants.filter(
    p => p.role !== '면접관' && (!participantFilter || participantFilter.includes(p.participantId)),
  )
  const visibleParticipants =
    !participantFilter && selectedParticipant !== 'all'
      ? participants.filter(p => p.participantId === selectedParticipant)
      : participants

  const sortedQuestions = [...report.questions].sort(
    (a, b) =>
      (typeof a.order === 'number' ? a.order : report.questions.indexOf(a)) -
      (typeof b.order === 'number' ? b.order : report.questions.indexOf(b)),
  )
  const sortedTranscript = [...transcript].sort(
    (a, b) =>
      (typeof a.order === 'number' ? a.order : a.index) -
        (typeof b.order === 'number' ? b.order : b.index) || a.index - b.index,
  )

  function switchTab(next: DetailTab) {
    setSubTab(next)
    onTabChange?.(next)
  }

  async function generate(ids: string[]) {
    if (pdfLock.current) return
    pdfLock.current = true
    setPdfBusy(true)
    try {
      const { downloadPdf } = await import('./PdfReport')
      await downloadPdf(entry, ids)
    } catch (e) {
      notify('PDF 생성 실패: ' + (e instanceof Error ? e.message : String(e)))
    } finally {
      pdfLock.current = false
      setPdfBusy(false)
    }
  }

  function startEdit(index: number) {
    const orig = transcript[index]
    setEditingIndex(index)
    setEditDraft({
      text: orig.text,
      participantId: orig.participantId,
      questionId: typeof orig.questionId === 'string' ? orig.questionId : '',
    })
  }

  function saveEdit(index: number) {
    if (!report.participants.some(p => p.participantId === editDraft.participantId)) {
      notify('존재하지 않는 화자 ID입니다.')
      return
    }
    if (editDraft.questionId && !report.questions.some(q => q.questionId === editDraft.questionId)) {
      notify('존재하지 않는 질문 ID입니다.')
      return
    }
    const uid = report.transcript[index].utteranceId
    const valid =
      typeof uid === 'string' &&
      uid &&
      report.transcript.filter(t => t.utteranceId === uid).length === 1
    update({
      ...migrated,
      modifiedAt: new Date().toISOString(),
      ...(valid
        ? {
            transcriptEditsById: {
              ...migrated.transcriptEditsById,
              [uid]: {
                text: editDraft.text,
                participantId: editDraft.participantId,
                questionId: editDraft.questionId,
              },
            },
          }
        : {
            transcriptEdits: {
              ...migrated.transcriptEdits,
              [String(index)]: {
                text: editDraft.text,
                participantId: editDraft.participantId,
                questionId: editDraft.questionId,
              },
            },
          }),
    })
    setEditingIndex(null)
  }

  function jumpToFeedback(participantId: string, questionId: string) {
    setSelectedParticipant(participantId)
    switchTab('feedback')
    window.setTimeout(() => {
      const el = document.getElementById(
        'feedback-' + encodeURIComponent(participantId) + '-' + encodeURIComponent(questionId),
      )
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 60)
  }

  function jumpToQuestionTranscript(questionId: string) {
    setTranscriptView('question')
    switchTab('transcript')
    window.setTimeout(() => {
      const el = document.getElementById('question-' + encodeURIComponent(questionId))
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 60)
  }

  function jumpToUtterance(utteranceId: string) {
    setTranscriptView('question')
    switchTab('transcript')
    setHighlightedUid(utteranceId)
    window.setTimeout(() => {
      const el = document.getElementById('utterance-' + encodeURIComponent(utteranceId))
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 70)
    window.setTimeout(() => {
      setHighlightedUid(curr => (curr === utteranceId ? null : curr))
    }, 2400)
  }

  function renderUtterance(t: (typeof transcript)[number], anchor = false) {
    const q = report.questions.find(q => q.questionId === t.questionId)
    const speaker = report.participants.find(p => p.participantId === t.participantId)
    const isEditing = editingIndex === t.index
    const isInterviewer = speaker?.role === '면접관'
    const uidStr = typeof t.utteranceId === 'string' ? t.utteranceId : ''
    const isHighlighted = Boolean(uidStr && highlightedUid === uidStr)
    return (
      <div
        className={`utterance ${isInterviewer ? 'is-interviewer' : ''} ${isHighlighted ? 'is-highlighted' : ''}`}
        key={t.index}
        id={
          uidStr
            ? 'utterance-' + encodeURIComponent(uidStr)
            : anchor && q
              ? 'question-' + encodeURIComponent(q.questionId)
              : undefined
        }
      >
        <div className="speaker">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <strong>{speaker?.name || '미확인'}</strong>
            <span
              className={`badge ${isInterviewer ? 'mixed' : ''}`}
              style={{ marginTop: 0, display: 'inline-flex' }}
            >
              {textValue(speaker?.role) || '미확인'}
            </span>
          </div>
          <span>
            {textValue(t.startTime) || ''}
            {t.unclear && (
              <span className="badge warn" style={{ marginLeft: textValue(t.startTime) ? 6 : 0, display: 'inline-flex' }}>
                불명확
              </span>
            )}
          </span>
        </div>
        <div>
          {isEditing ? (
            <div className="inline-editor" role="region" aria-label="발언 수정">
              <div className="inline-editor-grid">
                <label>
                  화자 선택
                  <select
                    value={editDraft.participantId}
                    onChange={e => setEditDraft({ ...editDraft, participantId: e.target.value })}
                  >
                    {report.participants.map(p => (
                      <option key={p.participantId} value={p.participantId}>
                        {p.name} ({textValue(p.role) || '미확인'}, {p.participantId})
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  연결 질문
                  <select
                    value={editDraft.questionId}
                    onChange={e => setEditDraft({ ...editDraft, questionId: e.target.value })}
                  >
                    <option value="">질문 연결 없음</option>
                    {sortedQuestions.map((item, idx) => (
                      <option key={item.questionId} value={item.questionId}>
                        Q{idx + 1}. {item.text.slice(0, 42)}
                        {item.text.length > 42 ? '…' : ''}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label>
                수정 발언
                <textarea
                  rows={3}
                  value={editDraft.text}
                  onChange={e => setEditDraft({ ...editDraft, text: e.target.value })}
                />
              </label>
              <div className="btn-group">
                <button className="primary small" onClick={() => saveEdit(t.index)}>
                  수정 저장
                </button>
                {editDraft.text !== t.originalText && (
                  <button
                    className="small"
                    type="button"
                    onClick={() => setEditDraft({ ...editDraft, text: t.originalText })}
                  >
                    원문 복원
                  </button>
                )}
                <button className="small" onClick={() => setEditingIndex(null)}>
                  취소
                </button>
              </div>
            </div>
          ) : (
            <>
              <p>{t.text}</p>
              {t.text !== t.originalText && <p className="original">원본: {t.originalText}</p>}
              {transcriptView === 'chronological' && (
                <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                  연결된 질문: {q?.text || '없음'}
                </p>
              )}
              <div className="utterance-actions">
                <button className="small" onClick={() => startEdit(t.index)}>
                  발언 수정
                </button>
                {q && participants.some(p => p.participantId === t.participantId) && (
                  <button
                    className="link small"
                    onClick={() => jumpToFeedback(t.participantId, q.questionId)}
                  >
                    질문별 피드백 보기 →
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    )
  }

  function renderFeedbackSection() {
    return (
      <>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
            marginBottom: 12,
          }}
        >
          <h2 data-guide="feedback" style={{ margin: 0 }}>
            응시자별 평가
          </h2>
          {!participantFilter && (
            <button
              className="primary"
              data-guide="pdf"
              disabled={pdfBusy}
              onClick={() => {
                if (
                  confirm(
                    '전체 PDF에는 다른 참여자의 개인정보가 포함될 수 있습니다. 다운로드할까요?',
                  )
                )
                  void generate(participants.map(p => p.participantId))
              }}
            >
              {pdfBusy ? 'PDF 준비 중…' : '전체 면접 PDF 다운로드'}
            </button>
          )}
        </div>

        {!participantFilter && participants.length > 1 && (
          <div className="chip-bar" role="group" aria-label="응시자 필터">
            <button
              className="chip"
              aria-pressed={selectedParticipant === 'all'}
              onClick={() => setSelectedParticipant('all')}
            >
              전체 응시자 ({participants.length}명)
            </button>
            {participants.map(p => (
              <button
                key={p.participantId}
                className="chip"
                aria-pressed={selectedParticipant === p.participantId}
                onClick={() => setSelectedParticipant(p.participantId)}
              >
                {p.name}
              </button>
            ))}
          </div>
        )}

        <details className="info-box">
          <summary>평가·근거 및 PDF 공유 안내</summary>
          <p style={{ marginTop: 8 }}>
            PDF에는 선택한 응시자의 개인정보와 면접 내용이 포함됩니다. 공유 전에 수신자를
            확인하세요.
          </p>
          <p style={{ marginBottom: 0 }}>
            분석자의 평가와 입력된 근거는 별개입니다. 확인되지 않은 출처는 미검증이며, 자체
            모의평가는 공식 채점이나 채용 예측이 아닙니다.
          </p>
        </details>

        {visibleParticipants.length === 0 && (
          <div className="card empty-state">
            <p>표시할 응시자 평가가 없습니다.</p>
          </div>
        )}

        {visibleParticipants.map(p => (
          <section className="card" key={p.participantId}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 12,
                flexWrap: 'wrap',
                marginBottom: 8,
              }}
            >
              <h3 style={{ margin: 0 }}>
                {p.name} ({p.participantId})
              </h3>
              <button
                className="small"
                disabled={pdfBusy}
                onClick={() => void generate([p.participantId])}
              >
                {pdfBusy ? 'PDF 준비 중…' : '개인별 PDF 다운로드'}
              </button>
            </div>

            {participantFeedback(entry, p.participantId).map(
              ({ question, utterances, evaluations }, idx) => (
                <div className="question-feedback" key={question.questionId}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      flexWrap: 'wrap',
                      marginBottom: 6,
                    }}
                  >
                    <span className={typeBadgeClass(question.type)}>
                      {textValue(question.type) || '미분류'}
                    </span>
                    <h4
                      id={
                        'feedback-' +
                        encodeURIComponent(p.participantId) +
                        '-' +
                        encodeURIComponent(question.questionId)
                      }
                      style={{ margin: 0 }}
                    >
                      Q{idx + 1}. {question.text}
                    </h4>
                  </div>

                  <div className="answer-quote">
                    <strong style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                      전사본 답변:{' '}
                    </strong>
                    {utterances.length
                      ? utterances.map(u => u.text).join(' / ')
                      : '연결된 발언 없음'}
                  </div>

                  {evaluations.length ? (
                    evaluations.map((ev, i) => {
                      const groups = evaluationGroups(ev, entry)
                      const primaryLabels = new Set([
                        '종합 평가',
                        '잘한 점',
                        '부족한 점',
                        '개선 방향',
                        '개선 답변 (원문에 없는 제안)',
                      ])
                      const primaryGroups = groups.filter(g => primaryLabels.has(g.label))
                      const secondaryGroups = groups.filter(g => !primaryLabels.has(g.label))
                      const renderGroup = (group: (typeof groups)[number]) => (
                        <section
                          className={`feedback-group ${groupTone(group.label)}`}
                          key={group.label}
                        >
                          <h5>{group.label}</h5>
                          {group.lines.map((line, k) => {
                            const isLead =
                              line.startsWith('평가 내용: ') ||
                              group.label === '종합 평가' ||
                              group.label.startsWith('개선 답변')
                            const colonIdx = line.indexOf(': ')
                            const hasKey = colonIdx > 0 && colonIdx < 16
                            const keyLabel = hasKey ? line.slice(0, colonIdx) : ''
                            const valText = hasKey ? line.slice(colonIdx + 2) : line
                            const isUtteranceRef =
                              !participantFilter &&
                              keyLabel === '발화 ID' &&
                              report.transcript.some(t => t.utteranceId === valText.trim())
                            return (
                              <p key={k} className={isLead ? 'feedback-lead' : 'feedback-meta'}>
                                {hasKey ? (
                                  <>
                                    <span className="feedback-key">{keyLabel}</span>
                                    {isUtteranceRef ? (
                                      <button
                                        type="button"
                                        className="link small"
                                        style={{ display: 'inline', padding: 0, minHeight: 'auto' }}
                                        onClick={() => jumpToUtterance(valText.trim())}
                                      >
                                        {valText.trim()} ↗ 전사본에서 보기
                                      </button>
                                    ) : (
                                      <span>{valText}</span>
                                    )}
                                  </>
                                ) : (
                                  line
                                )}
                              </p>
                            )
                          })}
                        </section>
                      )
                      return (
                        <div key={i}>
                          {primaryGroups.map(renderGroup)}
                          {secondaryGroups.length > 0 && (
                            <div className="secondary-feedback-grid">
                              {secondaryGroups.map(renderGroup)}
                            </div>
                          )}
                          <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', marginTop: 8 }}>
                            근거 검증 상태:{' '}
                            <span className="badge warn">
                              {textValue(ev.verificationStatus) || '미검증'}
                            </span>
                          </p>
                        </div>
                      )
                    })
                  ) : (
                    <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>평가 없음</p>
                  )}
                </div>
              ),
            )}

            {report.evaluations
              .filter(
                e =>
                  e.participantId === p.participantId &&
                  (!e.questionId || !report.questions.some(q => q.questionId === e.questionId)),
              )
              .map((ev, i) => (
                <div className="question-feedback" key={i}>
                  <h4>질문 미연결 평가</h4>
                  {evaluationGroups(ev, entry).map(group => (
                    <section
                      className={`feedback-group ${groupTone(group.label)}`}
                      key={group.label}
                    >
                      <h5>{group.label}</h5>
                      {group.lines.map((line, k) => (
                        <p key={k}>{line}</p>
                      ))}
                    </section>
                  ))}
                </div>
              ))}

            <div className="question-feedback">
              <h4>참고문헌</h4>
              {sourcesFor(entry, p.participantId).length === 0 ? (
                <p style={{ color: 'var(--text-muted)', fontSize: '0.88rem' }}>
                  연결된 참고문헌 없음
                </p>
              ) : (
                sourcesFor(entry, p.participantId).map((s, i) => (
                  <div className="source-item" key={i}>
                    {sourceDescription(s)} {textValue(s.pages)}{' '}
                    <span className={s.verified === true ? 'badge verified' : 'badge warn'}>
                      {s.verified === true ? '분석자 입력상 확인됨 (앱 미검증)' : '미검증'}
                    </span>
                  </div>
                ))
              )}
            </div>
          </section>
        ))}
      </>
    )
  }

  return (
    <>
      {!participantFilter && (legacyEdits.length > 0 || orphanEdits.length > 0) && (
        <div className="notice" style={{ display: 'block' }}>
          <p>
            <strong>
              일부 수정은 발화 ID가 없거나 충돌해 기존 순서에 묶여 있습니다. 원본 순서를 유지하고
              전체 백업을 보관하세요.
            </strong>
          </p>
          <details>
            <summary style={{ cursor: 'pointer', fontWeight: 700, marginTop: 6 }}>
              이전 수정 내역 확인 및 복구
            </summary>
            {legacyEdits.map(([index, old]) => {
              const original = report.transcript[Number(index)]
              const id = original?.utteranceId
              const unique =
                typeof id === 'string' &&
                id &&
                report.transcript.filter(t => t.utteranceId === id).length === 1
              const current = unique ? entry.transcriptEditsById?.[id] : undefined
              return (
                <div className="card" key={index} style={{ marginTop: 10 }}>
                  <p>
                    발화 순번 {Number(index) + 1} · 원문:{' '}
                    {original?.text || '원본 발화를 찾을 수 없음'}
                  </p>
                  <p>
                    이전 수정: {old.text ?? '(텍스트 수정 없음)'} · 화자{' '}
                    {old.participantId || '변경 없음'} · 질문 {old.questionId ?? '변경 없음'}
                  </p>
                  {current && (
                    <>
                      <p>
                        ID 기준 수정: {current.text ?? '(텍스트 수정 없음)'} · 화자{' '}
                        {current.participantId || '변경 없음'} · 질문{' '}
                        {current.questionId ?? '변경 없음'}
                      </p>
                      <p>선택한 수정만 활성화됩니다. 변경 전 전체 백업을 다운로드하세요.</p>
                      <div className="btn-group">
                        {(['old', 'current'] as const).map(choice => (
                          <button
                            key={choice}
                            className="small"
                            onClick={() => {
                              if (
                                !confirm(
                                  '선택하지 않은 수정은 활성 수정에서 제거됩니다. 전체 백업을 보관했나요?',
                                )
                              )
                                return
                              const remaining = { ...migrated.transcriptEdits }
                              delete remaining[index]
                              update({
                                ...migrated,
                                transcriptEdits: remaining,
                                transcriptEditsById: {
                                  ...migrated.transcriptEditsById,
                                  [id]: choice === 'old' ? old : current,
                                },
                                modifiedAt: new Date().toISOString(),
                              })
                            }}
                          >
                            {choice === 'old' ? '이전 수정 사용' : 'ID 기준 수정 유지'}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                  {!unique && (
                    <>
                      <p>
                        고유 발화 ID가 없어 자동 연결할 수 없습니다. 원문과 전체 백업을 대조한 뒤
                        대상 발화의 고유 ID를 알고 있을 때만 연결하세요.
                      </p>
                      {connectingIndex === index ? (
                        <div className="inline-editor">
                          <label>
                            연결할 발화 ID (고유한 기존 ID)
                            <input
                              value={connectTargetId}
                              onChange={e => setConnectTargetId(e.target.value)}
                              placeholder="예: u1"
                            />
                          </label>
                          <div className="btn-group">
                            <button
                              className="primary small"
                              onClick={() => {
                                const target = connectTargetId.trim()
                                if (
                                  report.transcript.filter(t => t.utteranceId === target).length !==
                                  1
                                ) {
                                  notify(
                                    '해당 발화 ID를 하나로 식별할 수 없습니다. 수정은 보존됩니다.',
                                  )
                                  return
                                }
                                if (migrated.transcriptEditsById?.[target]) {
                                  notify('대상 발화에 이미 수정이 있어 덮어쓰지 않았습니다.')
                                  return
                                }
                                if (
                                  !confirm(
                                    '선택한 발화에 이전 수정을 연결합니다. 원문을 대조하고 전체 백업을 보관했나요?',
                                  )
                                )
                                  return
                                const remaining = { ...migrated.transcriptEdits }
                                delete remaining[index]
                                update({
                                  ...migrated,
                                  transcriptEdits: remaining,
                                  transcriptEditsById: {
                                    ...migrated.transcriptEditsById,
                                    [target]: old,
                                  },
                                  modifiedAt: new Date().toISOString(),
                                })
                                setConnectingIndex(null)
                                setConnectTargetId('')
                              }}
                            >
                              연결 적용
                            </button>
                            <button
                              className="small"
                              onClick={() => {
                                setConnectingIndex(null)
                                setConnectTargetId('')
                              }}
                            >
                              취소
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          className="small"
                          onClick={() => {
                            setConnectingIndex(index)
                            setConnectTargetId('')
                          }}
                        >
                          고유 발화 ID에 연결
                        </button>
                      )}
                    </>
                  )}
                </div>
              )
            })}
            {orphanEdits.map(([id, edit]) => (
              <div className="card" key={id} style={{ marginTop: 10 }}>
                <p>
                  발화 ID {id}: 원본 발화를 하나로 식별할 수 없습니다. 수정 내역은 보존됩니다.
                </p>
                <p>
                  수정: {edit.text ?? '텍스트 수정 없음'} · 화자{' '}
                  {edit.participantId || '변경 없음'} · 질문 {edit.questionId ?? '변경 없음'}
                </p>
              </div>
            ))}
            <button
              className="small"
              style={{ marginTop: 10 }}
              onClick={() => download(entry, '전사-복구용-면접-기록')}
            >
              이 기록의 복구용 JSON 다운로드
            </button>
          </details>
        </div>
      )}

      {participantFilter ? (
        renderFeedbackSection()
      ) : (
        <>
          <div className="subtabs" role="tablist" aria-label="면접 상세 보기">
            <button
              role="tab"
              aria-selected={subTab === 'feedback'}
              className={`subtab ${subTab === 'feedback' ? 'active' : ''}`}
              onClick={() => switchTab('feedback')}
            >
              응시자별 평가 ({participants.length})
            </button>
            <button
              role="tab"
              aria-selected={subTab === 'transcript'}
              className={`subtab ${subTab === 'transcript' ? 'active' : ''}`}
              onClick={() => switchTab('transcript')}
            >
              화자별 전사본 ({transcript.length})
            </button>
            <button
              role="tab"
              aria-selected={subTab === 'overview'}
              className={`subtab ${subTab === 'overview' ? 'active' : ''}`}
              onClick={() => switchTab('overview')}
            >
              개요 · 참여자 연결 ({report.questions.length}문항)
            </button>
          </div>

          {subTab === 'feedback' && renderFeedbackSection()}

          {subTab === 'transcript' && (
            <>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                  flexWrap: 'wrap',
                  marginBottom: 12,
                }}
              >
                <h2 style={{ margin: 0 }}>화자별 전사본</h2>
                <div className="transcript-controls" role="group" aria-label="전사본 보기">
                  <button
                    className="small"
                    aria-pressed={transcriptView === 'question'}
                    onClick={() => setTranscriptView('question')}
                  >
                    질문별 보기
                  </button>
                  <button
                    className="small"
                    aria-pressed={transcriptView === 'chronological'}
                    onClick={() => setTranscriptView('chronological')}
                  >
                    전체 시간순 보기
                  </button>
                </div>
              </div>

              {transcript.length === 0 && (
                <div className="card empty-state">
                  <p>전사본 없음</p>
                </div>
              )}

              {transcriptView === 'chronological' ? (
                <section className="transcript-group" aria-label="전체 시간순 전사본">
                  <p style={{ fontSize: '0.86rem', color: 'var(--text-muted)' }}>
                    기록된 발언 순서대로 표시합니다. 시각이 없는 발언은 시각을 표시하지 않습니다.
                  </p>
                  {sortedTranscript.map(t =>
                    renderUtterance(
                      t,
                      Boolean(t.questionId) &&
                        sortedTranscript.find(x => x.questionId === t.questionId)?.index ===
                          t.index,
                    ),
                  )}
                </section>
              ) : (
                [
                  ...sortedQuestions.map((q, i) => ({
                    id: q.questionId,
                    label: `질문 ${i + 1}. ${q.text}`,
                    type: q.type,
                  })),
                  { id: '', label: '질문 미연결 발언', type: undefined },
                ].map(group => {
                  const utterances = sortedTranscript.filter(t =>
                    group.id
                      ? t.questionId === group.id
                      : !report.questions.some(q => q.questionId === t.questionId),
                  )
                  if (!utterances.length) return null
                  return (
                    <section
                      className="transcript-group"
                      key={group.id}
                      id={group.id ? 'question-' + encodeURIComponent(group.id) : undefined}
                    >
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
                        {group.type && (
                          <span className={typeBadgeClass(group.type)}>
                            {textValue(group.type)}
                          </span>
                        )}
                        <h3 style={{ margin: 0 }}>{group.label}</h3>
                      </div>
                      {utterances.map(t => renderUtterance(t))}
                    </section>
                  )
                })
              )}
            </>
          )}

          {subTab === 'overview' && (
            <>
              <section className="card" data-guide="mapping">
                <h2>참여자 연결</h2>
                <p style={{ fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
                  녹음 속 화자를 로컬 사람 프로필에 연결하면 사람별 누적 기록에서 모아볼 수
                  있습니다.
                </p>
                <div className="mapping-grid">
                  {report.participants.map(p => (
                    <label key={p.participantId}>
                      {p.name} ({textValue(p.role) || '미확인'})
                      <select
                        value={entry.links[p.participantId] || ''}
                        onChange={ev => {
                          const newLinks = { ...entry.links }
                          if (ev.target.value) newLinks[p.participantId] = ev.target.value
                          else delete newLinks[p.participantId]
                          update({
                            ...entry,
                            links: newLinks,
                            modifiedAt: new Date().toISOString(),
                          })
                        }}
                      >
                        <option value="">연결 없음</option>
                        {people.map(x => (
                          <option value={x.personId} key={x.personId}>
                            {x.name} {x.alias && `(${x.alias})`} · {x.personId.slice(0, 8)}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
              </section>

              <section className="card">
                <h2>질문 목록 ({sortedQuestions.length}개)</h2>
                {sortedQuestions.length === 0 ? (
                  <p style={{ color: 'var(--text-muted)' }}>등록된 질문이 없습니다.</p>
                ) : (
                  <div className="list-card">
                    {sortedQuestions.map((q, i) => {
                      const responders = report.participants
                        .filter(p =>
                          transcript.some(
                            t => t.questionId === q.questionId && t.participantId === p.participantId,
                          ),
                        )
                        .map(p => `${p.name} (${p.participantId})`)
                        .join(', ')
                      const hasEval = report.evaluations.some(e => e.questionId === q.questionId)
                      return (
                        <div className="row" key={q.questionId}>
                          <div className="row-main">
                            <button
                              className="link"
                              onClick={() => jumpToQuestionTranscript(q.questionId)}
                            >
                              {i + 1}. {q.text}
                            </button>
                            <div className="row-meta">
                              <span className={typeBadgeClass(q.type)}>
                                {textValue(q.type) || '미분류'}
                              </span>
                              <span>사전 질문지: {textValue(q.matchStatus) || '미확인'}</span>
                              {q.uncertain && <span className="badge warn">불확실</span>}
                              <span>답변자: {responders || '없음'}</span>
                              <span className={hasEval ? 'badge verified' : 'badge'}>
                                {hasEval ? '평가 있음' : '평가 없음'}
                              </span>
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </section>
            </>
          )}
        </>
      )}
    </>
  )
}

export function replaceEntry(data: Data, entry: Entry): Data {
  return {
    ...data,
    reports: data.reports.map(e => (e.report.reportId === entry.report.reportId ? entry : e)),
  }
}
