import type { Report } from './model'

export type DraftSpeaker = {
  rawName: string
  participantId: string
  name: string
  role: '면접관' | '응시자' | '미확인'
}

export type DraftQuestion = {
  questionId: string
  text: string
  type: '직무' | '인성' | '미분류'
}

export type DraftUtterance = {
  utteranceId: string
  rawSpeaker: string
  text: string
  startTime?: string
  questionId: string
  unclear: boolean
}

export type DraftSession = {
  date: string
  type: '직무' | '인성' | '혼합'
  hospital: string
  title: string
}

export const sampleClovaText = `참석자 1  00:05
낙상 고위험 환자를 발견했을 때 가장 먼저 무엇을 확인하시겠습니까?

참석자 2  00:14
먼저 환자의 의식 상태와 활력징후를 확인하고, 침대 난간과 낙상 주의 표시가 되어 있는지 점검하겠습니다.

참석자 3  00:29
[불명확] 저도 활력징후를 먼저 보고 주변 환경에 위험한 물건이 없는지 치우겠습니다.

참석자 1  00:45
좋습니다. 두 번째 질문입니다. 동료 간호사와 업무 우선순위로 의견이 다를 때 어떻게 조율하나요?

참석자 2  00:58
환자 안전과 직결된 급한 처치부터 먼저 합의하고, 각자 맡은 업무가 끝난 뒤 차분히 대화로 정리합니다.`

function normalizeTime(raw?: string): string | undefined {
  if (!raw) return undefined
  const m = raw.match(/(\d{1,2}:\d{2}(?::\d{2})?)/)
  return m ? m[1] : undefined
}

export function parseClovaText(rawText: string): {
  speakers: DraftSpeaker[]
  questions: DraftQuestion[]
  utterances: DraftUtterance[]
} {
  const lines = rawText.replace(/\r\n/g, '\n').split('\n')
  const parsed: { rawSpeaker: string; startTime?: string; text: string }[] = []

  // Pattern 1: "참석자 1  00:12" or "김간호 01:23:45" on its own header line
  const headerLineRe = /^(.{1,30}?)\s{1,}(\d{1,2}:\d{2}(?::\d{2})?)\s*$/
  // Pattern 2: "참석자 1 (00:12): 내용" or "김간호: 내용"
  const inlineColonRe = /^([^:\n]{1,30}?)(?:\s*\((\d{1,2}:\d{2}(?::\d{2})?)\))?\s*:\s+(.+)$/

  let current: { rawSpeaker: string; startTime?: string; textLines: string[] } | null = null

  const flush = () => {
    if (!current) return
    const text = current.textLines.join('\n').trim()
    if (text) {
      parsed.push({
        rawSpeaker: current.rawSpeaker.trim() || '화자 미확인',
        startTime: current.startTime,
        text,
      })
    }
    current = null
  }

  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed) {
      continue
    }
    const hMatch = trimmed.match(headerLineRe)
    if (hMatch) {
      flush()
      current = {
        rawSpeaker: hMatch[1],
        startTime: normalizeTime(hMatch[2]),
        textLines: [],
      }
      continue
    }
    const cMatch = trimmed.match(inlineColonRe)
    if (cMatch && !/^https?$/i.test(cMatch[1].trim())) {
      flush()
      current = {
        rawSpeaker: cMatch[1],
        startTime: normalizeTime(cMatch[2]),
        textLines: [cMatch[3]],
      }
      continue
    }
    if (current) {
      current.textLines.push(trimmed)
    } else {
      current = { rawSpeaker: '화자 1', textLines: [trimmed] }
    }
  }
  flush()

  const speakerMap = new Map<string, DraftSpeaker>()
  let spIdx = 1
  for (const item of parsed) {
    if (!speakerMap.has(item.rawSpeaker)) {
      const pid = `p${spIdx}`
      const guessInterviewer =
        spIdx === 1 &&
        (item.rawSpeaker.includes('면접관') || item.text.trim().endsWith('?'))
      speakerMap.set(item.rawSpeaker, {
        rawName: item.rawSpeaker,
        participantId: pid,
        name: item.rawSpeaker,
        role: guessInterviewer ? '면접관' : '응시자',
      })
      spIdx++
    }
  }

  const questions: DraftQuestion[] = []
  const utterances: DraftUtterance[] = []
  let activeQuestionId = ''
  let qIdx = 1
  let uIdx = 1

  for (const item of parsed) {
    const sp = speakerMap.get(item.rawSpeaker)!
    const looksLikeQuestion =
      sp.role === '면접관' && (item.text.includes('?') || item.text.includes('질문'))
    if (looksLikeQuestion || (!activeQuestionId && sp.role === '면접관')) {
      const qid = `q${qIdx++}`
      questions.push({
        questionId: qid,
        text: item.text.replace(/\s+/g, ' ').trim(),
        type: '미분류',
      })
      activeQuestionId = qid
    }
    const unclear = item.text.includes('[불명확]') || item.text.includes('(불명확)')
    utterances.push({
      utteranceId: `u${uIdx++}`,
      rawSpeaker: item.rawSpeaker,
      text: item.text,
      startTime: item.startTime,
      questionId: activeQuestionId,
      unclear,
    })
  }

  if (questions.length === 0 && utterances.length > 0) {
    questions.push({
      questionId: 'q1',
      text: '질문 1 (내용을 수정하세요)',
      type: '미분류',
    })
    utterances.forEach(u => {
      u.questionId = 'q1'
    })
  }

  return {
    speakers: [...speakerMap.values()],
    questions,
    utterances,
  }
}

export function draftToReport11(params: {
  reportId: string
  session: DraftSession
  speakers: DraftSpeaker[]
  questions: DraftQuestion[]
  utterances: DraftUtterance[]
}): Report {
  const speakerByRaw = new Map(params.speakers.map(s => [s.rawName, s]))
  const fallbackPid = params.speakers[0]?.participantId || 'p1'
  return {
    schemaVersion: '1.1',
    reportId: params.reportId.trim() || `draft-${Date.now()}`,
    session: {
      date: params.session.date,
      type: params.session.type,
      hospital: params.session.hospital.trim(),
      ...(params.session.title.trim() ? { title: params.session.title.trim() } : {}),
    },
    participants: params.speakers.map(s => ({
      participantId: s.participantId,
      name: s.name.trim() || s.rawName,
      role: s.role,
    })),
    questions: params.questions.map((q, idx) => ({
      questionId: q.questionId,
      text: q.text.trim() || `질문 ${idx + 1}`,
      type: q.type,
      order: idx + 1,
    })),
    transcript: params.utterances.map((u, idx) => {
      const sp = speakerByRaw.get(u.rawSpeaker)
      return {
        utteranceId: u.utteranceId,
        participantId: sp?.participantId || fallbackPid,
        text: u.text.trim(),
        ...(u.questionId ? { questionId: u.questionId } : {}),
        order: idx + 1,
        ...(u.startTime ? { startTime: u.startTime } : {}),
        ...(u.unclear ? { unclear: true } : {}),
      }
    }),
    evaluations: [],
    sources: [],
  }
}

export function buildChatGptPrompt(report: Report): string {
  return [
    '아래 간호사 모의면접 전사 초안을 바탕으로, Nurse Interview Lab 1.1 JSON 규격(schemaVersion: "1.1")에 맞는 단일 JSON 객체만 출력해 줘. 마크다운 코드 펜스나 설명 문구는 제외해.',
    '',
    '[분석 규칙]',
    '1. 아래 제공된 reportId, session, participants(participantId), questions(questionId), transcript(utteranceId)를 그대로 유지해.',
    '2. 실제 전사에 없는 발언이나 시각을 지어내지 말고, 각 평가(evaluations)는 반드시 실제 발언(utteranceIds)과 인용(quote)에 근거해.',
    '3. 직무 질문은 임상적으로 정확한 점/부족한 점/이유/보완 방법을, 인성 질문은 의도·논리성·구체성·전문직 태도·협력을 실제 발언 기준으로 평가해.',
    '4. 확인되지 않은 교재·페이지·병원 인재상은 지어내지 말고, 확인하지 않은 출처는 verified: false 또는 미검증으로 표시해.',
    '5. 개선 답변(improvedAnswer)은 원문이 아닌 제안으로 작성하고, 공식 채점이나 합격 예측으로 표현하지 마.',
    '',
    '[전사 초안 JSON 1.1]',
    JSON.stringify(report, null, 2),
  ].join('\n')
}
