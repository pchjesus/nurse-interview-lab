import React, { useMemo, useState } from 'react'
import { interviewType, title, type Entry } from './model'
import { effectiveTranscript, participantFeedback, sourcesFor } from './feedback'

type Props = {
  personName: string
  reports: Entry[]
  personId: string
  onOpenReport: (reportId: string) => void
  notify?: (text: string) => void
}

function collectSummaryTexts(value: unknown): string[] {
  if (!value) return []
  if (typeof value === 'string') return value.trim() ? [value.trim()] : []
  if (Array.isArray(value)) return value.flatMap(collectSummaryTexts)
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>
    if (typeof obj.content === 'string' && obj.content.trim()) return [obj.content.trim()]
  }
  return []
}

export default function GrowthSummary({ personName, reports, personId, onOpenReport, notify }: Props) {
  const [pdfBusy, setPdfBusy] = useState(false)
  const candidateIdsFor = (entry: Entry) =>
    Object.entries(entry.links)
      .filter(
        ([k, v]) =>
          v === personId &&
          entry.report.participants.find(p => p.participantId === k)?.role !== '면접관',
      )
      .map(([k]) => k)

  const sortedReports = useMemo(
    () =>
      [...reports]
        .filter(entry =>
          Object.entries(entry.links).some(
            ([k, v]) =>
              v === personId &&
              entry.report.participants.find(p => p.participantId === k)?.role !== '면접관',
          ),
        )
        .sort((a, b) => b.report.session.date.localeCompare(a.report.session.date)),
    [reports, personId],
  )

  const [leftId, setLeftId] = useState(sortedReports[1]?.report.reportId || '')
  const [rightId, setRightId] = useState(sortedReports[0]?.report.reportId || '')

  const stats = useMemo(() => {
    let job = 0
    let personality = 0
    let mixed = 0
    let totalAnswers = 0
    let totalSources = 0
    let verifiedSources = 0
    const strengths: { date: string; title: string; text: string }[] = []
    const weaknesses: { date: string; title: string; text: string }[] = []

    for (const entry of sortedReports) {
      const t = interviewType(entry.report)
      if (t === '직무') job++
      else if (t === '인성') personality++
      else mixed++

      const ids = candidateIdsFor(entry)
      const transcript = effectiveTranscript(entry)
      totalAnswers += transcript.filter(u => ids.includes(u.participantId)).length

      for (const pid of ids) {
        const srcs = sourcesFor(entry, pid)
        totalSources += srcs.length
        verifiedSources += srcs.filter(s => s.verified === true).length

        for (const ev of entry.report.evaluations.filter(e => e.participantId === pid)) {
          for (const s of collectSummaryTexts(ev.strengths)) {
            strengths.push({ date: entry.report.session.date, title: title(entry), text: s })
          }
          for (const w of collectSummaryTexts(ev.weaknesses)) {
            weaknesses.push({ date: entry.report.session.date, title: title(entry), text: w })
          }
        }
      }
    }

    return {
      total: sortedReports.length,
      job,
      personality,
      mixed,
      totalAnswers,
      totalSources,
      verifiedSources,
      strengths,
      weaknesses,
    }
  }, [sortedReports, personId])

  if (sortedReports.length === 0) return null

  const leftEntry = sortedReports.find(e => e.report.reportId === leftId) || sortedReports[1]
  const rightEntry = sortedReports.find(e => e.report.reportId === rightId) || sortedReports[0]

  const renderCompareColumn = (entry: Entry | undefined, label: string) => {
    if (!entry) return null
    const ids = candidateIdsFor(entry)
    const items = ids.flatMap(pid => participantFeedback(entry, pid))
    return (
      <div className="card" style={{ margin: 0 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <span className="badge mixed">{label}</span>
          <button className="link small" onClick={() => onOpenReport(entry.report.reportId)}>
            전체 보기 →
          </button>
        </div>
        <h3 style={{ marginBottom: 4 }}>{title(entry)}</h3>
        <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
          {entry.report.session.date} · {interviewType(entry.report)}면접 ·{' '}
          {entry.report.session.hospital || '병원 미입력'}
        </p>
        {items.slice(0, 4).map(({ question, utterances, evaluations }) => (
          <div className="question-feedback" key={question.questionId}>
            <div style={{ fontWeight: 700, fontSize: '0.88rem', marginBottom: 4 }}>
              {question.text}
            </div>
            <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', marginBottom: 4 }}>
              답변: {utterances.map(u => u.text).join(' / ') || '연결된 발언 없음'}
            </p>
            {evaluations.flatMap(ev => collectSummaryTexts(ev.weaknesses)).slice(0, 1).map((w, i) => (
              <p key={i} style={{ fontSize: '0.83rem', color: 'var(--amber)' }}>
                보완점: {w}
              </p>
            ))}
          </div>
        ))}
        {items.length > 4 && (
          <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: 8, marginBottom: 0 }}>
            외 {items.length - 4}개 문항 더 있음 (전체 보기에서 확인)
          </p>
        )}
      </div>
    )
  }

  const jobPct = stats.total ? Math.round((stats.job / stats.total) * 100) : 0
  const persPct = stats.total ? Math.round((stats.personality / stats.total) * 100) : 0
  const mixedPct = Math.max(0, 100 - jobPct - persPct)

  async function handleGrowthPdf() {
    if (pdfBusy) return
    setPdfBusy(true)
    try {
      const { downloadGrowthPdf } = await import('./PdfReport')
      await downloadGrowthPdf(personName, personId, sortedReports)
    } catch (e) {
      notify?.('누적 성장 PDF 생성 실패: ' + (e instanceof Error ? e.message : String(e)))
    } finally {
      setPdfBusy(false)
    }
  }

  return (
    <section className="panel-enter" aria-label="누적 성장 요약" style={{ marginBottom: 22 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
        <h2 style={{ margin: 0 }}>{personName} · 누적 성장 요약</h2>
        <button className="primary small" disabled={pdfBusy} onClick={() => void handleGrowthPdf()}>
          {pdfBusy ? 'PDF 준비 중…' : '누적 성장 PDF 다운로드'}
        </button>
      </div>
      <div className="stats-grid">
        <article className="stat-card">
          <span>참여 면접 / 답변 발화</span>
          <strong>
            {stats.total}회 · {stats.totalAnswers}건
          </strong>
          <div className="meter-track" aria-label="면접 유형 비율">
            {jobPct > 0 && <div className="meter-seg job" style={{ width: `${jobPct}%` }} title={`직무 ${stats.job}회`} />}
            {persPct > 0 && <div className="meter-seg personality" style={{ width: `${persPct}%` }} title={`인성 ${stats.personality}회`} />}
            {mixedPct > 0 && <div className="meter-seg mixed" style={{ width: `${mixedPct}%` }} title={`혼합 ${stats.mixed}회`} />}
          </div>
          <div className="stat-note">
            직무 {stats.job} · 인성 {stats.personality} · 혼합 {stats.mixed}
          </div>
        </article>

        <article className="stat-card">
          <span>누적 강점 · 보완점</span>
          <strong>
            강점 {stats.strengths.length} · 보완 {stats.weaknesses.length}
          </strong>
          <div className="stat-note">전체 참여 회차 기준 집계</div>
        </article>

        <article className="stat-card">
          <span>입력상 확인된 출처</span>
          <strong>
            {stats.verifiedSources} / {stats.totalSources}건
          </strong>
          <div className="stat-note">분석자 입력 기준 (앱 미검증)</div>
        </article>
      </div>

      {(stats.strengths.length > 0 || stats.weaknesses.length > 0) && (
        <div className="two-col" style={{ marginBottom: 16 }}>
          <div className="card" style={{ margin: 0 }}>
            <h3 style={{ color: 'var(--teal)' }}>반복 · 누적 강점</h3>
            {stats.strengths.length === 0 ? (
              <p style={{ color: 'var(--text-muted)', fontSize: '0.88rem' }}>기록된 강점이 없습니다.</p>
            ) : (
              stats.strengths.slice(0, 5).map((item, idx) => (
                <div className="growth-item" key={idx}>
                  <span className="growth-date">{item.date}</span>
                  <span>{item.text}</span>
                </div>
              ))
            )}
          </div>
          <div className="card" style={{ margin: 0 }}>
            <h3 style={{ color: 'var(--amber)' }}>집중 보완 포인트</h3>
            {stats.weaknesses.length === 0 ? (
              <p style={{ color: 'var(--text-muted)', fontSize: '0.88rem' }}>기록된 보완점이 없습니다.</p>
            ) : (
              stats.weaknesses.slice(0, 5).map((item, idx) => (
                <div className="growth-item" key={idx}>
                  <span className="growth-date">{item.date}</span>
                  <span>{item.text}</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {sortedReports.length >= 2 && (
        <div className="card">
          <h3>회차 간 답변 · 피드백 비교</h3>
          <div className="controls" style={{ marginTop: 8 }}>
            <label>
              이전/기준 회차
              <select
                value={leftEntry?.report.reportId || ''}
                onChange={e => setLeftId(e.target.value)}
              >
                {sortedReports.map(r => (
                  <option key={r.report.reportId} value={r.report.reportId}>
                    {r.report.session.date} · {title(r)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              비교 회차
              <select
                value={rightEntry?.report.reportId || ''}
                onChange={e => setRightId(e.target.value)}
              >
                {sortedReports.map(r => (
                  <option key={r.report.reportId} value={r.report.reportId}>
                    {r.report.session.date} · {title(r)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="two-col">
            {renderCompareColumn(leftEntry, '기준 회차')}
            {renderCompareColumn(rightEntry, '비교 회차')}
          </div>
        </div>
      )}
    </section>
  )
}
