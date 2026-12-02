import React, { useEffect, useRef, useState } from 'react'
import { ZodError } from 'zod'
import sample from './data/sample.json'
import { createRoot } from 'react-dom/client'
import {
  backupSchema,
  reportSchema,
  empty,
  title,
  originalTitle,
  selectReports,
  parseJSON,
  download,
  type Data,
  type Report,
  migrateEdits,
  interviewType,
  reportWarnings,
  mergeBackup,
} from './model'
import * as storage from './storage'
import './style.css'
import ReportDetails, { replaceEntry, type DetailTab } from './ReportDetails'
import { effectiveTranscript } from './feedback'
import Guide, { guideSteps } from './Guide'
import DraftWorkspace from './DraftWorkspace'
import GrowthSummary from './GrowthSummary'
import PracticeTimer, { type PracticeExportPayload } from './PracticeTimer'

const key = 'nurse-interview-lab-persistent'
const uid = () => crypto.randomUUID()
const fmt = (s: string) => `${s.slice(0, 4)}년 ${Number(s.slice(5, 7))}월 ${Number(s.slice(8, 10))}일`
const errorText = (e: unknown) =>
  e instanceof ZodError
    ? e.issues.map(i => `${i.path.length ? i.path.join('.') : '전체'}: ${i.message}`).join(' / ')
    : e instanceof Error
      ? e.message
      : '알 수 없는 오류가 발생했습니다.'

function highlightMatch(text: string, query: string): React.ReactNode {
  const q = query.trim()
  if (!q) return text
  const idx = text.toLocaleLowerCase().indexOf(q.toLocaleLowerCase())
  if (idx === -1) return text
  return (
    <>
      {text.slice(0, idx)}
      <mark className="search-hit">{text.slice(idx, idx + q.length)}</mark>
      {text.slice(idx + q.length)}
    </>
  )
}

function typeBadgeClass(type: '직무' | '인성' | '혼합') {
  if (type === '직무') return 'badge job'
  if (type === '인성') return 'badge personality'
  return 'badge mixed'
}

function App() {
  const [realData, setRealData] = useState<Data>(empty)
  const [practiceData, setPracticeData] = useState<Data>(empty)
  const [practice, setPractice] = useState(false)
  const [tab, setTab] = useState('대시보드')
  const [personId, setPersonId] = useState('')
  const [reportId, setReportId] = useState('')
  const [persistent, setPersistent] = useState(false)
  const [transition, setTransition] = useState(false)
  const [ready, setReady] = useState(false)
  const [status, setStatus] = useState('메모리 전용 · 창을 닫으면 데이터가 사라집니다')
  const [message, setMessage] = useState('')
  const [draft, setDraft] = useState('')
  const [preview, setPreview] = useState<Report | null>(null)
  const [links, setLinks] = useState<Record<string, string>>({})
  const [name, setName] = useState('')
  const [alias, setAlias] = useState('')
  const [personSearch, setPersonSearch] = useState('')
  const [personSort, setPersonSort] = useState('name')
  const [importOpen, setImportOpen] = useState(false)
  const [editingTitle, setEditingTitle] = useState(false)
  const [titleDraft, setTitleDraft] = useState('')
  const [editingPerson, setEditingPerson] = useState(false)
  const [personDraft, setPersonDraft] = useState({ name: '', alias: '' })
  const [forcedDetailTab, setForcedDetailTab] = useState<DetailTab | null>(null)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [dirtyBackup, setDirtyBackup] = useState(false)
  const [pendingDraftPayload, setPendingDraftPayload] = useState<PracticeExportPayload | null>(null)
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 860px)').matches : false,
  )

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 860px)')
    const onChange = () => setIsMobile(mq.matches)
    onChange()
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  const data = practice ? practiceData : realData
  const [filter, setFilter] = useState({
    search: '',
    person: '',
    type: '',
    hospital: '',
    from: '',
    to: '',
    sort: 'new',
  })

  const queue = useRef<Promise<void>>(Promise.resolve())
  const current = useRef(realData)
  const revision = useRef(0)
  const pending = useRef(0)
  const blocked = useRef(false)
  const transitionLock = useRef(false)
  const transitionMode = useRef<'enable' | 'disable' | null>(null)
  current.current = realData

  const [paused, setPaused] = useState(false)
  const [storageInfo, setStorageInfo] = useState('')
  const [guideStep, setGuideStep] = useState<number | null>(null)

  useEffect(() => {
    let active = true
    ;(async () => {
      try {
        const mode = localStorage.getItem(key)
        if (mode === 'yes' || mode === 'paused') {
          const saved = await storage.indexedDBRepository.read()
          revision.current = saved.revision
          if (active) {
            if (saved.data) {
              const next = { ...saved.data, reports: saved.data.reports.map(migrateEdits) }
              current.current = next
              setRealData(next)
            }
            const activeMode =
              mode === 'yes' && saved.mode !== 'paused' && saved.mode !== 'disabled'
            setPersistent(activeMode)
            setPaused(!activeMode && !!saved.data)
            setStatus(
              activeMode
                ? '기기 저장 사용 중'
                : saved.data
                  ? '자동 저장 일시 중지 · 마지막 저장본을 불러왔습니다'
                  : '메모리 전용 · 저장본이 없습니다',
            )
          }
        }
      } catch (e) {
        blocked.current = true
        if (active) {
          setStatus('저장 데이터 읽기 실패 · 자동 저장 중지')
          setMessage(errorText(e))
        }
      } finally {
        if (active) setReady(true)
      }
    })()
    return () => {
      active = false
    }
  }, [])

  function update(next: Data) {
    if (practice) {
      setPracticeData(next)
      return
    }
    setDirtyBackup(true)
    current.current = next
    setRealData(next)
    if (persistent && transitionMode.current !== 'disable') {
      if (blocked.current) {
        setStatus('저장 중지 · 현재 변경은 메모리에만 있습니다')
        return
      }
      pending.current++
      setStatus('기기에 저장 중…')
      queue.current = queue.current
        .then(async () => {
          if (blocked.current) return
          try {
            if (localStorage.getItem(key) !== 'yes')
              throw Error(
                '다른 탭에서 저장 설정이 변경되었습니다. 현재 내용을 백업하고 새로고침하세요.',
              )
            revision.current = await storage.indexedDBRepository.write(next, revision.current)
          } catch (e) {
            blocked.current = true
            setStatus('저장 실패 · 현재 변경은 메모리에만 있습니다')
            setMessage(errorText(e))
          }
        })
        .finally(() => {
          pending.current--
          if (!pending.current && !blocked.current && transitionMode.current !== 'disable')
            setStatus('기기 저장 완료')
        })
    } else if (paused) {
      setStatus('자동 저장 일시 중지 · 변경은 메모리에만 있습니다')
    }
  }

  async function enable() {
    if (practice || transitionLock.current) return
    if (
      !confirm(
        paused
          ? '자동 저장을 다시 켜면 현재 화면의 내용이 기기에 저장됩니다. 계속할까요?'
          : '현재 기록을 이 브라우저에 저장하고 이후 변경을 자동 저장합니다. 브라우저 데이터 삭제 등으로 사라질 수 있습니다. 이전 버전의 다른 탭은 먼저 닫아 주세요. 동의하나요?',
      )
    )
      return
    transitionLock.current = true
    transitionMode.current = 'enable'
    setTransition(true)
    setStatus('기기에 저장 중…')
    try {
      await queue.current
      const existing = await storage.indexedDBRepository.read()
      if (blocked.current && localStorage.getItem(key) === 'yes')
        throw Error('기존 저장본을 읽지 못했습니다. 덮어쓰지 않고 중지합니다.')
      if (!paused && !existing.data && localStorage.getItem(key) !== 'yes')
        revision.current = existing.revision
      else if (existing.revision !== revision.current) throw new storage.StorageConflict()
      if (!paused && existing.data && localStorage.getItem(key) !== 'yes')
        throw Error('기기에 기존 저장본이 있습니다. 현재 내용을 백업한 뒤 저장본을 확인하세요.')
      blocked.current = false
      await storage.saveLatest(
        () => current.current,
        async snapshot => {
          revision.current = await storage.indexedDBRepository.write(
            snapshot,
            revision.current,
            true,
          )
        },
      )
      localStorage.setItem(key, 'yes')
      setPaused(false)
      setPersistent(true)
      setStatus('기기 저장 완료')
    } catch (e) {
      blocked.current = true
      setStatus('저장 설정 실패 · 최신 저장 상태를 확인하지 못했습니다. 전체 백업을 보관하세요.')
      setMessage(errorText(e))
    } finally {
      transitionLock.current = false
      transitionMode.current = null
      setTransition(false)
    }
  }

  async function pause() {
    if (practice || transitionLock.current) return
    transitionLock.current = true
    transitionMode.current = 'disable'
    setTransition(true)
    try {
      await queue.current
      revision.current = await storage.indexedDBRepository.pause(revision.current)
      localStorage.setItem(key, 'paused')
      setPersistent(false)
      setPaused(true)
      setStatus(
        '자동 저장 일시 중지 · 기존 저장본은 유지되며 저장되지 않은 변경은 메모리에만 있습니다',
      )
    } catch (e) {
      setStatus('일시 중지 실패 · 최근 변경은 메모리에 있을 수 있습니다')
      setMessage(errorText(e))
    } finally {
      transitionLock.current = false
      transitionMode.current = null
      setTransition(false)
    }
  }

  async function disable() {
    if (practice || transitionLock.current) return
    if (!confirm('기기에 저장된 기록을 영구 삭제할까요? 현재 화면의 데이터는 유지됩니다.')) return
    transitionLock.current = true
    transitionMode.current = 'disable'
    setTransition(true)
    try {
      await queue.current
      revision.current = await storage.indexedDBRepository.remove(revision.current)
      localStorage.removeItem(key)
      blocked.current = false
      setPersistent(false)
      setPaused(false)
      setStatus('메모리 전용 · 창을 닫으면 데이터가 사라집니다')
    } catch (e) {
      setStatus('삭제 완료 여부를 확인하지 못했습니다. 현재 내용을 백업하세요.')
      setMessage(errorText(e))
    } finally {
      transitionLock.current = false
      transitionMode.current = null
      setTransition(false)
    }
  }

  async function recoverSaved() {
    if (practice || transitionLock.current) return
    transitionLock.current = true
    setTransition(true)
    try {
      await queue.current
      const saved = await storage.indexedDBRepository.read()
      if (!saved.data) {
        setMessage('기기에 복구할 저장본이 없습니다.')
        return
      }
      if (
        !confirm(
          '현재 화면 기록을 기기의 마지막 저장본으로 교체할까요? 먼저 현재 내용을 전체 백업하세요.',
        )
      )
        return
      localStorage.setItem(key, 'paused')
      revision.current = saved.revision
      blocked.current = false
      const next = { ...saved.data, reports: saved.data.reports.map(migrateEdits) }
      current.current = next
      setRealData(next)
      setPersistent(false)
      setPaused(true)
      setPersonId('')
      setReportId('')
      setStatus('기기 저장본을 불러왔습니다 · 자동 저장 일시 중지')
    } catch (e) {
      setMessage('저장본 읽기 실패: ' + errorText(e))
    } finally {
      transitionLock.current = false
      setTransition(false)
    }
  }

  async function retrySave() {
    if (practice || transitionLock.current || !persistent) return
    transitionLock.current = true
    transitionMode.current = 'enable'
    setTransition(true)
    setStatus('기기에 저장 중…')
    try {
      await queue.current
      if (localStorage.getItem(key) !== 'yes')
        throw Error('다른 탭에서 저장 설정이 변경되었습니다. 현재 내용을 백업하고 새로고침하세요.')
      await storage.saveLatest(
        () => current.current,
        async snapshot => {
          revision.current = await storage.indexedDBRepository.write(snapshot, revision.current)
        },
      )
      blocked.current = false
      setStatus('기기 저장 완료')
    } catch (e) {
      blocked.current = true
      setStatus('저장 실패 · 현재 변경은 메모리에만 있습니다')
      setMessage(errorText(e))
    } finally {
      transitionLock.current = false
      transitionMode.current = null
      setTransition(false)
    }
  }

  async function requestPersistence() {
    if (!navigator.storage?.persist) {
      setStorageInfo('이 브라우저는 지속 저장 요청을 지원하지 않습니다.')
      return
    }
    try {
      const granted = await navigator.storage.persist()
      setStorageInfo(
        granted
          ? '브라우저가 지속 저장을 허용했습니다. 데이터 보존이 보장되지는 않으므로 백업하세요.'
          : '브라우저가 지속 저장을 허용하지 않았습니다. 전체 백업을 보관하세요.',
      )
    } catch (e) {
      setStorageInfo('지속 저장 요청 실패: ' + errorText(e))
    }
  }

  function inspect(text: string) {
    try {
      const r = reportSchema.parse(parseJSON(text))
      const existing = data.reports.find(e => e.report.reportId === r.reportId)
      setPreview(r)
      setLinks(
        Object.fromEntries(
          r.participants.map(p => {
            if (existing?.links[p.participantId]) return [p.participantId, existing.links[p.participantId]]
            if (p.role === '면접관') return [p.participantId, 'none']
            const matches = data.people.filter(person => person.name.trim() === p.name.trim())
            return [p.participantId, matches.length === 1 ? matches[0].personId : 'new']
          }),
        ),
      )
      setMessage(
        existing
          ? '이미 가져온 reportId입니다. 아래 미리보기에서 기존 기록을 업데이트(전사 수정·제목 유지)할 수 있습니다.'
          : '',
      )
    } catch (e) {
      setPreview(null)
      setMessage('보고서 검증 실패: ' + errorText(e))
    }
  }

  async function readFile(file: File, backup: boolean | 'merge' = false) {
    try {
      if (file.size > 5 * 1024 * 1024) throw Error('파일은 5MB 이하여야 합니다.')
      const text = await file.text()
      if (backup === 'merge') {
        const incoming = backupSchema.parse(parseJSON(text))
        const merged = mergeBackup(data, incoming)
        update(merged.data)
        const skipped = merged.skippedPeople + merged.skippedReports
        setMessage(
          `백업을 병합했습니다. (새 사람 ${merged.addedPeople}명, 새 면접 기록 ${merged.addedReports}건 추가${skipped > 0 ? ` · 중복 ${skipped}건 건너뜀` : ''})`,
        )
      } else if (backup) {
        const restored = backupSchema.parse(parseJSON(text))
        const parsed = { ...restored, reports: restored.reports.map(migrateEdits) }
        if (confirm('현재 데이터를 백업 내용으로 모두 교체할까요? 먼저 현재 데이터를 백업하세요.')) {
          update(parsed)
          setPersonId('')
          setReportId('')
          setMessage('백업을 복원했습니다.')
        }
      } else {
        setDraft(text)
        inspect(text)
      }
    } catch (e) {
      setMessage('파일 처리 실패: ' + errorText(e))
    }
  }

  function importReport() {
    if (!preview) return
    const existing = data.reports.find(e => e.report.reportId === preview.reportId)
    const people = [...data.people]
    const mapped: Record<string, string> = {}
    for (const p of preview.participants) {
      let id = links[p.participantId]
      if (id === 'new') {
        id = uid()
        people.push({ personId: id, name: p.name, alias: '' })
      }
      if (id && id !== 'none') mapped[p.participantId] = id
    }
    if (existing) {
      update({
        ...data,
        people,
        reports: data.reports.map(e =>
          e.report.reportId === preview.reportId
            ? {
                ...e,
                report: preview,
                links: mapped,
                modifiedAt: new Date().toISOString(),
              }
            : e,
        ),
      })
      setPreview(null)
      setDraft('')
      setImportOpen(false)
      setReportId(preview.reportId)
      setForcedDetailTab('feedback')
      setMessage('기존 면접 기록을 업데이트했습니다. (기존 제목과 전사 수정 내역은 유지됩니다.)')
      setTab('면접 기록')
      return
    }
    update({
      ...data,
      people,
      reports: [
        ...data.reports,
        {
          report: preview,
          links: mapped,
          displayTitle: null,
          modifiedAt: new Date().toISOString(),
        },
      ],
    })
    setPreview(null)
    setDraft('')
    setImportOpen(false)
    setMessage('면접 보고서를 가져왔습니다.')
    setTab('면접 기록')
  }

  const selectedPerson = data.people.find(p => p.personId === personId)
  const selectedReport = data.reports.find(e => e.report.reportId === reportId)
  const personReports = (id: string) =>
    data.reports.filter(e => Object.values(e.links).includes(id))
  const filtered = selectReports(data, filter)
  const people = data.people
    .filter(p => (p.name + ' ' + p.alias).toLowerCase().includes(personSearch.toLowerCase()))
    .sort((a, b) => {
      const ar = personReports(a.personId)
      const br = personReports(b.personId)
      return (
        (personSort === 'count'
          ? br.length - ar.length
          : personSort === 'recent'
            ? (br.map(x => x.report.session.date).sort().at(-1) || '').localeCompare(
                ar.map(x => x.report.session.date).sort().at(-1) || '',
              )
            : a.name.localeCompare(b.name, 'ko')) || a.personId.localeCompare(b.personId)
      )
    })

  function practiceExample(): Data {
    const report = reportSchema.parse(sample)
    const people = report.participants
      .filter(p => p.role === '응시자')
      .map(p => ({ personId: 'practice-' + p.participantId, name: p.name, alias: '' }))
    return {
      ...empty(),
      people,
      reports: [
        {
          report,
          links: Object.fromEntries(
            report.participants
              .filter(p => p.role === '응시자')
              .map(p => [p.participantId, 'practice-' + p.participantId]),
          ),
          displayTitle: null,
          modifiedAt: new Date().toISOString(),
        },
      ],
    }
  }

  function startGuide(withPractice: boolean) {
    if (withPractice) {
      setPracticeData(practiceExample())
      setPractice(true)
    }
    setPersonId('')
    setReportId('')
    setTab('대시보드')
    setForcedDetailTab(null)
    setGuideStep(0)
  }

  function goGuide(step: number) {
    if (step < 0 || step >= guideSteps.length) return
    setGuideStep(step)
    setPersonId('')
    if (step < 2) {
      setTab('대시보드')
      setReportId('')
      setForcedDetailTab(null)
    } else if (step === 2) {
      setTab('면접 기록')
      setReportId('')
      setImportOpen(true)
      setForcedDetailTab(null)
    } else if (step === 6) {
      setTab('설정')
      setReportId('')
      setForcedDetailTab(null)
    } else {
      setTab('면접 기록')
      setReportId(practice ? sample.reportId : data.reports[0]?.report.reportId || '')
      setForcedDetailTab(step === 3 ? 'overview' : 'feedback')
    }
  }

  function exitPractice() {
    setGuideStep(null)
    setPractice(false)
    setPracticeData(empty())
    setPersonId('')
    setReportId('')
    setForcedDetailTab(null)
    setTab('대시보드')
  }

  function navigateTab(next: string) {
    setTab(next)
    setReportId('')
    setPersonId('')
    setEditingTitle(false)
    setEditingPerson(false)
    setForcedDetailTab(null)
  }

  function showReport(id: string) {
    setReportId(id)
    setEditingTitle(false)
    setForcedDetailTab('feedback')
    setTab('면접 기록')
  }

  function openImportFromDashboard() {
    setTab('면접 기록')
    setReportId('')
    setImportOpen(true)
  }

  const storageTone = practice
    ? 'is-practice'
    : persistent && !blocked.current
      ? 'is-saved'
      : blocked.current || paused
        ? 'is-warn'
        : ''
  const storageShort = practice
    ? '가상 연습 모드'
    : persistent && !blocked.current
      ? '기기 저장 켜짐'
      : paused
        ? '자동 저장 일시 중지'
        : '메모리 전용'
  const statusText = practice ? '가상 연습은 메모리에서만 진행됩니다' : status

  const showImportCard = importOpen || data.reports.length === 0 || preview !== null

  if (!ready) return <main>저장 데이터를 확인하는 중입니다…</main>

  function importDraftReport(report: Report, speakerLinks: Record<string, string>) {
    if (data.reports.some(e => e.report.reportId === report.reportId)) {
      setMessage('이미 같은 reportId의 면접 기록이 있습니다.')
      return
    }
    const nextPeople = [...data.people]
    const mapped: Record<string, string> = {}
    for (const p of report.participants) {
      let target = speakerLinks[p.participantId]
      if (!target) {
        if (p.role === '면접관') target = 'none'
        else {
          const matches = nextPeople.filter(person => person.name.trim() === p.name.trim())
          target = matches.length === 1 ? matches[0].personId : 'new'
        }
      }
      if (target === 'new') {
        const pid = uid()
        nextPeople.push({ personId: pid, name: p.name, alias: '' })
        mapped[p.participantId] = pid
      } else if (target !== 'none' && nextPeople.some(person => person.personId === target)) {
        mapped[p.participantId] = target
      }
    }
    update({
      ...data,
      people: nextPeople,
      reports: [
        ...data.reports,
        {
          report,
          links: mapped,
          displayTitle: null,
          modifiedAt: new Date().toISOString(),
        },
      ],
    })
    setReportId(report.reportId)
    setForcedDetailTab('transcript')
    setTab('면접 기록')
    setMessage('CLOVA 초안을 면접 기록으로 저장했습니다. 화자별 전사본에서 바로 확인·수정할 수 있습니다.')
  }

  const navItems = [
    { id: '대시보드', short: '대시', count: null },
    { id: '모의연습', short: '연습', count: null },
    { id: '초안 작업실', short: '초안', count: null },
    { id: '사람', short: '사람', count: data.people.length },
    { id: '면접 기록', short: '기록', count: data.reports.length },
    { id: '설정', short: '설정', count: null },
  ] as const

  return (
    <div className={`app-shell ${!isMobile && sidebarCollapsed ? 'collapsed' : ''}`}>
      {!isMobile && (
        <aside className="sidebar" aria-label="주 메뉴">
          <div className="sidebar-top">
            {!sidebarCollapsed && (
              <div className="brand">
                <strong>Nurse Interview Lab</strong>
                <small>간호사 모의면접 기록 워크벤치</small>
              </div>
            )}
            <button
              className="sidebar-toggle"
              aria-expanded={!sidebarCollapsed}
              aria-label={sidebarCollapsed ? '사이드바 펼치기' : '사이드바 접기'}
              title={sidebarCollapsed ? '사이드바 펼치기' : '사이드바 접기'}
              onClick={() => setSidebarCollapsed(v => !v)}
            >
              {sidebarCollapsed ? '»' : '« 접기'}
            </button>
          </div>

          <nav className="nav-list" aria-label="데스크톱 메뉴">
            {navItems.map(item => (
              <button
                key={item.id}
                aria-label={item.id}
                title={item.id}
                data-guide={item.id === '면접 기록' ? 'nav-records' : undefined}
                className={`nav-btn ${tab === item.id ? 'active' : ''}`}
                onClick={() => navigateTab(item.id)}
              >
                <span>{sidebarCollapsed ? item.short : item.id}</span>
                {!sidebarCollapsed && item.count !== null && (
                  <span className="nav-count" aria-hidden="true">
                    {item.count}
                  </span>
                )}
              </button>
            ))}
          </nav>

          <div className="sidebar-footer">
            {!sidebarCollapsed && (
              <div className={`storage-pill ${storageTone}`} role="status">
                <strong>{storageShort}</strong>
                <span>{statusText}</span>
                {!practice && dirtyBackup && data.reports.length > 0 && (
                  <div style={{ marginTop: 6, fontSize: '0.76rem', fontWeight: 700 }}>
                    · 백업 이후 변경사항 있음
                  </div>
                )}
              </div>
            )}
            <button
              data-guide="help"
              aria-label="사용법"
              title="사용법"
              style={{ width: '100%' }}
              onClick={() => startGuide(false)}
            >
              {sidebarCollapsed ? '?' : '사용법'}
            </button>
          </div>
        </aside>
      )}

      <div className="workspace">
        {isMobile && (
          <header className="mobile-header">
            <div className="mobile-header-top">
              <div className="brand" style={{ padding: 0 }}>
                <strong>Nurse Interview Lab</strong>
                <small role="status">{statusText}</small>
              </div>
              <button className="small" data-guide="help" onClick={() => startGuide(false)}>
                사용법
              </button>
            </div>
            <nav className="mobile-nav" aria-label="주 메뉴">
              {navItems.map(item => (
                <button
                  key={item.id}
                  aria-label={item.id}
                  data-guide={item.id === '면접 기록' ? 'nav-records' : undefined}
                  className={tab === item.id ? 'primary' : ''}
                  onClick={() => navigateTab(item.id)}
                >
                  {item.id}
                </button>
              ))}
            </nav>
          </header>
        )}

        <main>
          {practice && (
            <div className="practice-banner" role="status">
              <span>가상 연습 중 · 실제 기록과 기기 저장을 변경하지 않습니다.</span>
              <button className="small" onClick={exitPractice}>
                연습 종료
              </button>
            </div>
          )}

          {message && (
            <div className="notice" role="alert">
              <span>{message}</span>
              <button className="small" onClick={() => setMessage('')}>
                닫기
              </button>
            </div>
          )}

          {tab === '모의연습' && (
            <PracticeTimer
              notify={setMessage}
              onSendToDraft={payload => {
                setPendingDraftPayload(payload)
                setTab('초안 작업실')
                setMessage('연습 메모를 초안 작업실로 옮겼습니다. 화자와 질문을 확인해 주세요.')
              }}
            />
          )}

          {tab === '초안 작업실' && (
            <DraftWorkspace
              people={data.people}
              onImportDraft={importDraftReport}
              notify={setMessage}
              initialPayload={pendingDraftPayload}
              onConsumeInitialPayload={() => setPendingDraftPayload(null)}
            />
          )}

          {tab === '대시보드' && (
            <>
              <div className="page-head">
                <div>
                  <h1>대시보드</h1>
                  <p className="page-sub">
                    간호사 모의면접의 전사본과 외부 평가를 기기에서 안전하게 정리합니다.
                  </p>
                </div>
                <div className="btn-group">
                  <button onClick={() => navigateTab('초안 작업실')}>+ CLOVA 초안 정리</button>
                  <button className="primary" onClick={openImportFromDashboard}>
                    + 새 면접 가져오기
                  </button>
                </div>
              </div>

              <section className="hero-card" data-guide="start">
                <h2>처음 시작하기</h2>
                <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.92rem' }}>
                  별도 도구에서 만든 전사·평가 JSON 1.1을 가져와 응시자별 피드백과 PDF로
                  관리하세요.
                </p>
                <div className="hero-flow" aria-label="권장 사용 흐름">
                  {[
                    '1. CLOVA Note 전사',
                    '2. ChatGPT 분석',
                    '3. JSON 가져오기',
                    '4. 참여자 연결',
                    '5. 피드백 · PDF',
                    '6. 전체 백업',
                  ].map(stepLabel => (
                    <span className="hero-step" key={stepLabel}>
                      {stepLabel}
                    </span>
                  ))}
                </div>
                <div className="btn-group">
                  <button className="primary" onClick={() => startGuide(true)}>
                    가상 데이터로 연습
                  </button>
                  <button onClick={() => startGuide(false)}>단계별 사용법</button>
                </div>
                <p style={{ marginTop: 10, marginBottom: 0, fontSize: '0.83rem', color: 'var(--text-muted)' }}>
                  연습 데이터는 별도 메모리에서만 사용하며 실제 기록을 변경하지 않습니다.
                </p>
              </section>

              <div className="stats-grid">
                <article className="stat-card">
                  <span>등록된 사람</span>
                  <strong>{data.people.length}명</strong>
                  <div className="stat-note">동명이인은 별도 ID로 구분</div>
                </article>
                <article className="stat-card">
                  <span>면접 기록</span>
                  <strong>{data.reports.length}건</strong>
                  <div className="stat-note">질문별·응시자별 PDF 지원</div>
                </article>
                <article className="stat-card">
                  <span>저장 상태</span>
                  <strong style={{ fontSize: '1.15rem', marginTop: 8 }}>{storageShort}</strong>
                  <div className="stat-note">
                    <button
                      className="link small"
                      style={{ padding: 0, minHeight: 24 }}
                      onClick={() => navigateTab('설정')}
                    >
                      저장 및 백업 설정 →
                    </button>
                  </div>
                </article>
              </div>

              <h2>최근 면접</h2>
              <div className="list-card">
                {data.reports.length === 0 ? (
                  <div className="empty-state">
                    <p>아직 등록된 면접 기록이 없습니다.</p>
                    <div className="btn-group" style={{ justifyContent: 'center' }}>
                      <button className="primary" onClick={openImportFromDashboard}>
                        JSON 보고서 가져오기
                      </button>
                      <button onClick={() => startGuide(true)}>가상 데이터로 체험하기</button>
                    </div>
                  </div>
                ) : (
                  selectReports(data, {
                    search: '',
                    person: '',
                    type: '',
                    hospital: '',
                    from: '',
                    to: '',
                    sort: 'new',
                  })
                    .slice(0, 5)
                    .map(e => {
                      const t = interviewType(e.report)
                      return (
                        <div className="row" key={e.report.reportId}>
                          <div className="row-main">
                            <button
                              className="link"
                              onClick={() => showReport(e.report.reportId)}
                            >
                              {title(e)}
                            </button>
                            <div className="row-meta">
                              <span className={typeBadgeClass(t)}>{t}</span>
                              <span>{fmt(e.report.session.date)}</span>
                              <span>{e.report.session.hospital || '병원 미입력'}</span>
                              <span>질문 {e.report.questions.length}개</span>
                            </div>
                          </div>
                          <button
                            className="small"
                            onClick={() => showReport(e.report.reportId)}
                          >
                            열기
                          </button>
                        </div>
                      )
                    })
                )}
              </div>
            </>
          )}

          {tab === '사람' &&
            (selectedPerson ? (
              <>
                <div style={{ marginBottom: 14 }}>
                  <button
                    className="small"
                    onClick={() => {
                      setPersonId('')
                      setEditingPerson(false)
                    }}
                  >
                    ← 사람 목록
                  </button>
                </div>

                <section className="report-header">
                  {editingPerson ? (
                    <div className="inline-editor" style={{ margin: 0 }}>
                      <div className="inline-editor-grid">
                        <label>
                          표시 이름
                          <input
                            value={personDraft.name}
                            onChange={e =>
                              setPersonDraft({ ...personDraft, name: e.target.value })
                            }
                          />
                        </label>
                        <label>
                          별칭 (선택)
                          <input
                            value={personDraft.alias}
                            onChange={e =>
                              setPersonDraft({ ...personDraft, alias: e.target.value })
                            }
                          />
                        </label>
                      </div>
                      <div className="btn-group" style={{ marginTop: 10 }}>
                        <button
                          className="primary small"
                          onClick={() => {
                            if (!personDraft.name.trim()) {
                              setMessage('이름을 입력하세요.')
                              return
                            }
                            update({
                              ...data,
                              people: data.people.map(p =>
                                p.personId === personId
                                  ? {
                                      ...p,
                                      name: personDraft.name.trim(),
                                      alias: personDraft.alias.trim(),
                                    }
                                  : p,
                              ),
                            })
                            setEditingPerson(false)
                          }}
                        >
                          저장
                        </button>
                        <button className="small" onClick={() => setEditingPerson(false)}>
                          취소
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="report-header-top">
                      <div>
                        <h1>{selectedPerson.name}</h1>
                        <p className="page-sub">
                          별칭: {selectedPerson.alias || '없음'} · 참여 면접{' '}
                          {personReports(personId).length}회
                        </p>
                      </div>
                      <div className="btn-group">
                        <button
                          className="small"
                          onClick={() => {
                            setPersonDraft({
                              name: selectedPerson.name,
                              alias: selectedPerson.alias,
                            })
                            setEditingPerson(true)
                          }}
                        >
                          이름 및 별칭 수정
                        </button>
                        <button
                          className="danger small"
                          onClick={() => {
                            if (
                              confirm(
                                '사람을 삭제하고 모든 연결을 해제할까요? 면접 기록은 유지됩니다.',
                              )
                            ) {
                              update({
                                ...data,
                                people: data.people.filter(p => p.personId !== personId),
                                reports: data.reports.map(e => ({
                                  ...e,
                                  links: Object.fromEntries(
                                    Object.entries(e.links).filter(([, v]) => v !== personId),
                                  ),
                                })),
                              })
                              setPersonId('')
                            }
                          }}
                        >
                          사람 삭제
                        </button>
                      </div>
                    </div>
                  )}
                </section>

                <GrowthSummary
                  personName={selectedPerson.name}
                  reports={personReports(personId)}
                  personId={personId}
                  onOpenReport={showReport}
                  notify={setMessage}
                />

                <h2>참여한 면접 ({personReports(personId).length}건)</h2>
                {personReports(personId).length === 0 ? (
                  <div className="card empty-state">
                    <p>아직 연결된 면접 기록이 없습니다.</p>
                  </div>
                ) : (
                  personReports(personId).map((e, idx) => {
                    const ids = Object.entries(e.links)
                      .filter(([, v]) => v === personId)
                      .map(([k]) => k)
                    const t = interviewType(e.report)
                    return (
                      <details className="card" key={e.report.reportId} open={idx === 0}>
                        <summary style={{ cursor: 'pointer', listStyle: 'none' }}>
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              gap: 12,
                              flexWrap: 'wrap',
                            }}
                          >
                            <div>
                              <strong style={{ color: 'var(--primary)', fontSize: '1rem' }}>
                                {title(e)}
                              </strong>
                              <div className="row-meta" style={{ marginTop: 4 }}>
                                <span className={typeBadgeClass(t)}>{t}</span>
                                <span>{fmt(e.report.session.date)}</span>
                                <span>{e.report.session.hospital || '병원 미입력'}</span>
                                <span>
                                  답변{' '}
                                  {effectiveTranscript(e).some(x => ids.includes(x.participantId))
                                    ? '있음'
                                    : '없음'}
                                </span>
                                <span>
                                  평가{' '}
                                  {e.report.evaluations.some(x => ids.includes(x.participantId))
                                    ? '있음'
                                    : '없음'}
                                </span>
                              </div>
                            </div>
                            <button
                              className="small"
                              onClick={ev => {
                                ev.preventDefault()
                                showReport(e.report.reportId)
                              }}
                            >
                              전체 면접 보기
                            </button>
                          </div>
                        </summary>
                        <div style={{ marginTop: 16 }}>
                          {ids
                            .filter(
                              id =>
                                e.report.participants.find(p => p.participantId === id)?.role !==
                                '면접관',
                            )
                            .map(id => (
                              <div key={id}>
                                <ReportDetails
                                  entry={e}
                                  participantFilter={[id]}
                                  update={updated => update(replaceEntry(data, updated))}
                                  notify={setMessage}
                                />
                              </div>
                            ))}
                        </div>
                      </details>
                    )
                  })
                )}
              </>
            ) : (
              <>
                <div className="page-head">
                  <div>
                    <h1>사람</h1>
                    <p className="page-sub">
                      응시자 프로필을 관리하고 회차별 면접 피드백을 모아봅니다.
                    </p>
                  </div>
                </div>

                <section className="card">
                  <h2>사람 추가</h2>
                  <div className="controls" style={{ marginBottom: 0 }}>
                    <label>
                      이름
                      <input
                        value={name}
                        onChange={e => setName(e.target.value)}
                        placeholder="예: 김간호"
                      />
                    </label>
                    <label>
                      별칭 (선택)
                      <input
                        value={alias}
                        onChange={e => setAlias(e.target.value)}
                        placeholder="예: 스터디 A조"
                      />
                    </label>
                    <button
                      className="primary"
                      onClick={() => {
                        if (!name.trim()) {
                          setMessage('이름을 입력하세요.')
                          return
                        }
                        update({
                          ...data,
                          people: [
                            ...data.people,
                            { personId: uid(), name: name.trim(), alias: alias.trim() },
                          ],
                        })
                        setName('')
                        setAlias('')
                      }}
                    >
                      추가
                    </button>
                  </div>
                </section>

                <div className="controls">
                  <label>
                    사람 검색
                    <input
                      value={personSearch}
                      onChange={e => setPersonSearch(e.target.value)}
                      placeholder="이름 또는 별칭 검색"
                    />
                  </label>
                  <label style={{ maxWidth: 220 }}>
                    정렬
                    <select value={personSort} onChange={e => setPersonSort(e.target.value)}>
                      <option value="name">이름순</option>
                      <option value="recent">최근 면접순</option>
                      <option value="count">면접 횟수순</option>
                    </select>
                  </label>
                </div>

                <div className="list-card">
                  {people.length === 0 ? (
                    <div className="empty-state">
                      <p>등록된 사람이 없습니다. 위에서 사람을 추가하거나 보고서를 가져오세요.</p>
                    </div>
                  ) : (
                    people.map(p => {
                      const rs = personReports(p.personId)
                      return (
                        <div className="row" key={p.personId}>
                          <div className="row-main">
                            <button className="link" onClick={() => setPersonId(p.personId)}>
                              {p.name}
                              {p.alias && ` (${p.alias})`}
                            </button>
                            <div className="row-meta">
                              <span>총 {rs.length}회</span>
                              <span className="badge job">
                                직무 {rs.filter(e => interviewType(e.report) === '직무').length}
                              </span>
                              <span className="badge personality">
                                인성 {rs.filter(e => interviewType(e.report) === '인성').length}
                              </span>
                              <span className="badge mixed">
                                혼합 {rs.filter(e => interviewType(e.report) === '혼합').length}
                              </span>
                            </div>
                          </div>
                          <button className="small" onClick={() => setPersonId(p.personId)}>
                            기록 보기
                          </button>
                        </div>
                      )
                    })
                  )}
                </div>
              </>
            ))}

          {tab === '면접 기록' &&
            (selectedReport ? (
              <>
                <div style={{ marginBottom: 14 }}>
                  <button
                    className="small"
                    onClick={() => {
                      setReportId('')
                      setEditingTitle(false)
                    }}
                  >
                    ← 면접 목록
                  </button>
                </div>

                <section className="report-header">
                  {editingTitle ? (
                    <div className="inline-editor" style={{ margin: 0 }}>
                      <label>
                        표시 제목
                        <input
                          value={titleDraft}
                          onChange={e => setTitleDraft(e.target.value)}
                        />
                      </label>
                      <div className="btn-group" style={{ marginTop: 10 }}>
                        <button
                          className="primary small"
                          onClick={() => {
                            if (!titleDraft.trim()) {
                              setMessage('제목을 입력하세요.')
                              return
                            }
                            update({
                              ...data,
                              reports: data.reports.map(e =>
                                e === selectedReport
                                  ? {
                                      ...e,
                                      displayTitle: titleDraft.trim(),
                                      modifiedAt: new Date().toISOString(),
                                    }
                                  : e,
                              ),
                            })
                            setEditingTitle(false)
                          }}
                        >
                          제목 저장
                        </button>
                        <button className="small" onClick={() => setEditingTitle(false)}>
                          취소
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="report-header-top">
                      <div>
                        <h1>{title(selectedReport)}</h1>
                        <div className="meta-line">
                          <span className={typeBadgeClass(interviewType(selectedReport.report))}>
                            {interviewType(selectedReport.report)}면접
                          </span>
                          <span>{fmt(selectedReport.report.session.date)}</span>
                          <span>{selectedReport.report.session.hospital || '병원 미입력'}</span>
                        </div>
                        <p style={{ margin: 0, fontSize: '0.83rem', color: 'var(--text-muted)' }}>
                          원본 제목: {originalTitle(selectedReport.report)}
                        </p>
                      </div>
                      <div className="btn-group">
                        <button
                          className="small"
                          onClick={() => {
                            setTitleDraft(title(selectedReport))
                            setEditingTitle(true)
                          }}
                        >
                          제목 수정
                        </button>
                        {selectedReport.displayTitle !== null && (
                          <button
                            className="small"
                            onClick={() =>
                              update({
                                ...data,
                                reports: data.reports.map(e =>
                                  e === selectedReport
                                    ? {
                                        ...e,
                                        displayTitle: null,
                                        modifiedAt: new Date().toISOString(),
                                      }
                                    : e,
                                ),
                              })
                            }
                          >
                            원래 제목 복원
                          </button>
                        )}
                        <button
                          className="small"
                          onClick={() => download(selectedReport.report, title(selectedReport))}
                        >
                          원본 JSON 내보내기
                        </button>
                        <button
                          className="danger small"
                          onClick={() => {
                            if (confirm('이 면접 기록을 삭제할까요?')) {
                              update({
                                ...data,
                                reports: data.reports.filter(e => e !== selectedReport),
                              })
                              setReportId('')
                            }
                          }}
                        >
                          기록 삭제
                        </button>
                      </div>
                    </div>
                  )}
                </section>

                <ReportDetails
                  entry={selectedReport}
                  people={data.people}
                  forcedTab={forcedDetailTab}
                  onTabChange={() => setForcedDetailTab(null)}
                  update={updated => update(replaceEntry(data, updated))}
                  notify={setMessage}
                />
              </>
            ) : (
              <>
                <div className="page-head">
                  <div>
                    <h1>면접 기록</h1>
                    <p className="page-sub">
                      가져온 모의면접 기록을 검색하고 응시자별 평가·전사본을 확인합니다.
                    </p>
                  </div>
                  <div className="btn-group">
                    <button
                      className="small"
                      onClick={() => download(sample, '가상-면접-예시')}
                    >
                      가상 JSON 예시 다운로드
                    </button>
                    {data.reports.length > 0 && (
                      <button
                        className="primary"
                        onClick={() => setImportOpen(v => !v)}
                      >
                        {showImportCard ? '가져오기 닫기' : '+ 보고서 가져오기'}
                      </button>
                    )}
                  </div>
                </div>

                {showImportCard && (
                  <section className="card" data-guide="import">
                    <h2>보고서 가져오기</h2>
                    <p style={{ fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
                      개별 보고서 JSON(1.0 / 1.1, 최대 5MB)만 가져올 수 있습니다. 예시는 모두 가상
                      데이터이며 실제 임상 근거가 아닙니다.
                    </p>
                    <div className="two-col">
                      <label
                        className="drop"
                        onDragOver={e => e.preventDefault()}
                        onDrop={e => {
                          e.preventDefault()
                          const f = e.dataTransfer.files[0]
                          if (f) void readFile(f)
                        }}
                      >
                        <strong>JSON 파일 놓기 또는 선택</strong>
                        <span
                          style={{
                            display: 'block',
                            fontSize: '0.82rem',
                            color: 'var(--text-muted)',
                            margin: '4px 0 8px',
                          }}
                        >
                          컴퓨터에 저장된 .json 파일을 끌어다 놓으세요
                        </span>
                        <input
                          type="file"
                          accept=".json,application/json"
                          onChange={e => {
                            const f = e.target.files?.[0]
                            if (f) void readFile(f)
                            e.target.value = ''
                          }}
                        />
                      </label>
                      <div>
                        <label style={{ marginTop: 0 }}>
                          JSON 붙여넣기
                          <textarea
                            value={draft}
                            onChange={e => {
                              setDraft(e.target.value)
                              setPreview(null)
                            }}
                            rows={4}
                            placeholder='{"schemaVersion":"1.1", ...}'
                          />
                        </label>
                        <button className="primary" onClick={() => inspect(draft)}>
                          검증 및 미리보기
                        </button>
                      </div>
                    </div>

                    {preview && (
                      <div className="inline-editor" style={{ marginTop: 16 }}>
                        <h3>가져오기 미리보기</h3>
                        {reportWarnings(preview).length > 0 && (
                          <div className="notice" role="alert" style={{ display: 'block' }}>
                            <strong>기존 형식의 연결을 확인하세요.</strong>
                            {reportWarnings(preview).map((warning, i) => (
                              <p key={i}>{warning}</p>
                            ))}
                          </div>
                        )}
                        <div className="meta-line">
                          <strong>{originalTitle(preview)}</strong>
                          <span>· {fmt(preview.session.date)}</span>
                          <span>· {preview.session.hospital || '병원 미입력'}</span>
                        </div>
                        <p style={{ fontSize: '0.88rem' }}>
                          질문 {preview.questions.length}개 (직무{' '}
                          {preview.questions.filter(q => q.type === '직무').length} · 인성{' '}
                          {preview.questions.filter(q => q.type === '인성').length}) · 전사본{' '}
                          {preview.transcript.length
                            ? `있음 (${preview.transcript.length}개)`
                            : '없음'}{' '}
                          · 평가{' '}
                          {preview.evaluations.length
                            ? `있음 (${preview.evaluations.length}개)`
                            : '없음'}
                        </p>
                        <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                          참고문헌 {preview.sources.length}개 · 분석자 확인 입력{' '}
                          {preview.sources.filter(s => s.verified === true).length}개 · 미검증{' '}
                          {preview.sources.filter(s => s.verified !== true).length}개. 앱은 출처를
                          독립 검증하지 않습니다.
                        </p>
                        <p style={{ fontSize: '0.85rem' }}>
                          참여자:{' '}
                          {preview.participants
                            .map(
                              p =>
                                `${p.name} (${typeof p.role === 'string' ? p.role : '미확인'}, ${p.participantId})`,
                            )
                            .join(', ')}
                        </p>
                        <div className="mapping-grid" style={{ margin: '12px 0' }}>
                          {preview.participants.map(p => (
                            <label key={p.participantId}>
                              {p.name} ({p.participantId})
                              <select
                                value={links[p.participantId]}
                                onChange={e =>
                                  setLinks({ ...links, [p.participantId]: e.target.value })
                                }
                              >
                                <option value="new">새 사람 등록</option>
                                <option value="none">연결하지 않음</option>
                                {data.people.map(x => (
                                  <option key={x.personId} value={x.personId}>
                                    {x.name} {x.alias && `(${x.alias})`} · {x.personId.slice(0, 8)}
                                  </option>
                                ))}
                              </select>
                            </label>
                          ))}
                        </div>
                        <button className="primary" onClick={importReport}>
                          {data.reports.some(e => e.report.reportId === preview.reportId)
                            ? '기존 기록 업데이트 (전사 수정·제목 유지)'
                            : '가져오기 완료'}
                        </button>
                      </div>
                    )}
                  </section>
                )}

                <section className="card" style={{ padding: '16px 18px' }}>
                  <div className="controls" style={{ marginBottom: 0 }}>
                    {(
                      [
                        ['search', '제목 검색', 'text'],
                        ['hospital', '지원 병원', 'text'],
                        ['from', '시작 날짜', 'date'],
                        ['to', '종료 날짜', 'date'],
                      ] as const
                    ).map(([k, label, type]) => (
                      <label key={k}>
                        {label}
                        <input
                          type={type}
                          value={filter[k]}
                          onChange={e => setFilter({ ...filter, [k]: e.target.value })}
                        />
                      </label>
                    ))}
                    <label>
                      사람
                      <select
                        value={filter.person}
                        onChange={e => setFilter({ ...filter, person: e.target.value })}
                      >
                        <option value="">전체</option>
                        {data.people.map(p => (
                          <option key={p.personId} value={p.personId}>
                            {p.name} {p.alias} · {p.personId.slice(0, 8)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      유형
                      <select
                        value={filter.type}
                        onChange={e => setFilter({ ...filter, type: e.target.value })}
                      >
                        <option value="">전체</option>
                        <option>직무</option>
                        <option>인성</option>
                        <option>혼합</option>
                      </select>
                    </label>
                    <label>
                      정렬
                      <select
                        value={filter.sort}
                        onChange={e => setFilter({ ...filter, sort: e.target.value })}
                      >
                        <option value="new">최신순</option>
                        <option value="old">오래된 날짜순</option>
                        <option value="title">제목순</option>
                        <option value="modified">최근 수정순</option>
                      </select>
                    </label>
                  </div>
                </section>

                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 10,
                    marginBottom: 10,
                  }}
                >
                  <p style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--text-secondary)', margin: 0 }}>
                    {filtered.length}건
                  </p>
                  {(filter.search ||
                    filter.hospital ||
                    filter.from ||
                    filter.to ||
                    filter.person ||
                    filter.type) && (
                    <button
                      className="small"
                      onClick={() =>
                        setFilter({
                          search: '',
                          person: '',
                          type: '',
                          hospital: '',
                          from: '',
                          to: '',
                          sort: filter.sort,
                        })
                      }
                    >
                      검색·필터 초기화
                    </button>
                  )}
                </div>

                <div className="list-card">
                  {filtered.length === 0 ? (
                    <div className="empty-state">
                      <p>
                        {data.reports.length === 0
                          ? '아직 가져온 면접 기록이 없습니다.'
                          : '검색 또는 필터 조건에 맞는 면접 기록이 없습니다.'}
                      </p>
                      {data.reports.length > 0 && (
                        <button
                          className="small"
                          onClick={() =>
                            setFilter({
                              search: '',
                              person: '',
                              type: '',
                              hospital: '',
                              from: '',
                              to: '',
                              sort: 'new',
                            })
                          }
                        >
                          전체 기록 보기
                        </button>
                      )}
                    </div>
                  ) : (
                    filtered.map(e => {
                      const t = interviewType(e.report)
                      return (
                        <div className="row" key={e.report.reportId}>
                          <div className="row-main">
                            <button
                              className="link"
                              onClick={() => showReport(e.report.reportId)}
                            >
                              {highlightMatch(title(e), filter.search)}
                            </button>
                            <div className="row-meta">
                              <span className={typeBadgeClass(t)}>{t}</span>
                              <span>{fmt(e.report.session.date)}</span>
                              <span>{e.report.session.hospital || '병원 미입력'}</span>
                              <span>
                                응시자{' '}
                                {e.report.participants.filter(p => p.role !== '면접관').length}명
                              </span>
                            </div>
                          </div>
                          <button
                            className="small"
                            onClick={() => showReport(e.report.reportId)}
                          >
                            상세 보기
                          </button>
                        </div>
                      )
                    })
                  )}
                </div>
              </>
            ))}

          {tab === '설정' && (
            <>
              <div className="page-head">
                <div>
                  <h1>설정</h1>
                  <p className="page-sub">
                    기기 저장 여부와 전체 백업·복원을 관리합니다. 서버 자동 동기화는 사용하지
                    않습니다.
                  </p>
                </div>
              </div>

              <div className="two-col">
                <section className="card">
                  <h2>데이터 저장</h2>
                  <div className={`storage-pill ${storageTone}`} style={{ marginBottom: 14 }}>
                    <strong>{storageShort}</strong>
                    <span>{practice ? '가상 연습은 저장되지 않습니다' : status}</span>
                  </div>
                  <p style={{ fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
                    기본은 메모리 전용입니다. 기기 저장을 켜면 이 브라우저의 IndexedDB에 저장되며,
                    일시 중지는 마지막 저장본을 유지합니다.
                  </p>

                  <div className="btn-group" style={{ marginBottom: 12 }}>
                    {persistent ? (
                      <>
                        {blocked.current && (
                          <button
                            className="primary"
                            disabled={transition || practice}
                            onClick={() => void retrySave()}
                          >
                            저장 다시 시도
                          </button>
                        )}
                        <button
                          disabled={transition || practice}
                          onClick={() => void pause()}
                        >
                          자동 저장 일시 중지
                        </button>
                        <button
                          className="danger"
                          disabled={transition || practice}
                          onClick={() => void disable()}
                        >
                          기기 저장 끄기
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          className="primary"
                          disabled={transition || practice}
                          onClick={() => void enable()}
                        >
                          {paused ? '자동 저장 다시 켜기' : '기기 저장 켜기'}
                        </button>
                        {paused && (
                          <button
                            className="danger"
                            disabled={transition || practice}
                            onClick={() => void disable()}
                          >
                            저장된 데이터 영구 삭제
                          </button>
                        )}
                      </>
                    )}
                    {!persistent && (
                      <button
                        disabled={transition || practice}
                        onClick={() => void recoverSaved()}
                      >
                        기기에 남은 저장본 불러오기
                      </button>
                    )}
                  </div>

                  {persistent && (
                    <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                      기기 저장 끄기는 저장본을 영구 삭제합니다. 일시 중지는 저장본을 유지합니다.
                    </p>
                  )}

                  <hr style={{ border: 0, borderTop: '1px solid var(--border)', margin: '14px 0' }} />

                  <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                    지속 저장은 브라우저에 요청할 수 있으나 영구 보존을 보장하지 않습니다.
                  </p>
                  <button
                    className="small"
                    disabled={practice}
                    onClick={() => void requestPersistence()}
                  >
                    브라우저 지속 저장 요청
                  </button>
                  {storageInfo && (
                    <p role="status" style={{ marginTop: 8, fontSize: '0.85rem' }}>
                      {storageInfo}
                    </p>
                  )}

                  <details className="info-box">
                    <summary>개인정보 및 브라우저 저장소 주의사항</summary>
                    <p style={{ marginTop: 8 }}>
                      면접 데이터는 서버에 자동 저장되지 않으며, 링크를 공유해도 다른 사람과 자동
                      동기화되지 않습니다. JSON 백업과 PDF에는 개인정보가 포함될 수 있으니 공유
                      대상을 확인하세요.
                    </p>
                    <p style={{ marginBottom: 0 }}>
                      GitHub Pages의 같은 도메인에 있는 다른 경로의 프로젝트는 브라우저 저장소가
                      별도 보안 영역으로 격리되지 않습니다. 브라우저 데이터 삭제 시 기록이 사라질 수
                      있으므로 정기적으로 전체 백업을 보관하세요.
                    </p>
                  </details>
                </section>

                <section className="card" data-guide="backup">
                  <h2>백업 및 복원</h2>
                  <p style={{ fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
                    사람 프로필, 연결 정보, 전사 수정 내역을 모두 포함한 전체 JSON 백업을
                    내려받거나 복원합니다.
                  </p>
                  <div className="btn-group" style={{ marginBottom: 14 }}>
                    <button
                      className="primary"
                      onClick={() => {
                        download(data, '면접-전체-백업')
                        if (!practice) setDirtyBackup(false)
                      }}
                    >
                      전체 백업 내보내기
                    </button>
                  </div>

                  <label className="drop" style={{ textAlign: 'left', marginBottom: 14 }}>
                    <strong>전체 백업 복원</strong>
                    <span
                      style={{
                        display: 'block',
                        fontSize: '0.82rem',
                        color: 'var(--text-muted)',
                        margin: '4px 0 6px',
                      }}
                    >
                      복원하면 현재 데이터 전체가 백업 내용으로 교체됩니다.
                    </span>
                    <input
                      type="file"
                      accept=".json,application/json"
                      onChange={e => {
                        const f = e.target.files?.[0]
                        if (f) void readFile(f, true)
                        e.target.value = ''
                      }}
                    />
                  </label>

                  <label className="drop" style={{ textAlign: 'left', marginBottom: 14 }}>
                    <strong>다른 백업에서 새 기록만 합치기 (병합)</strong>
                    <span
                      style={{
                        display: 'block',
                        fontSize: '0.82rem',
                        color: 'var(--text-muted)',
                        margin: '4px 0 6px',
                      }}
                    >
                      현재 기록을 유지한 채, 중복되지 않는 새 사람과 면접 기록만 추가합니다.
                    </span>
                    <input
                      type="file"
                      accept=".json,application/json"
                      onChange={e => {
                        const f = e.target.files?.[0]
                        if (f) void readFile(f, 'merge')
                        e.target.value = ''
                      }}
                    />
                  </label>

                  <hr style={{ border: 0, borderTop: '1px solid var(--border)', margin: '14px 0' }} />

                  <button
                    className="danger"
                    onClick={() => {
                      if (
                        confirm('사람과 면접 기록을 모두 삭제할까요? 이 작업은 되돌릴 수 없습니다.')
                      )
                        update(empty())
                    }}
                  >
                    모든 데이터 삭제
                  </button>
                </section>
              </div>
            </>
          )}

          {guideStep !== null && (
            <Guide step={guideStep} onStep={goGuide} onClose={() => setGuideStep(null)} />
          )}
        </main>
      </div>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
