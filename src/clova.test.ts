import { describe, expect, it } from 'vitest'
import { reportSchema } from './model'
import { buildChatGptPrompt, draftToReport11, parseClovaText, sampleClovaText } from './clova'

describe('clova transcript parser and draft builder', () => {
  it('parses CLOVA Note speaker timestamps, unclear tags, and questions', () => {
    const parsed = parseClovaText(sampleClovaText)
    expect(parsed.speakers).toHaveLength(3)
    expect(parsed.speakers[0].role).toBe('면접관')
    expect(parsed.questions).toHaveLength(2)
    expect(parsed.utterances).toHaveLength(5)
    expect(parsed.utterances[0].startTime).toBe('00:05')
    expect(parsed.utterances[2].unclear).toBe(true)
    expect(parsed.utterances[4].questionId).toBe('q2')
  })

  it('produces valid schemaVersion 1.1 report and ChatGPT prompt', () => {
    const parsed = parseClovaText(sampleClovaText)
    const report = draftToReport11({
      reportId: 'clova-draft-001',
      session: {
        date: '2026-12-01',
        type: '혼합',
        hospital: '가상대학병원',
        title: '모의면접 초안',
      },
      ...parsed,
    })
    expect(() => reportSchema.parse(report)).not.toThrow()
    const prompt = buildChatGptPrompt(report)
    expect(prompt).toContain('clova-draft-001')
    expect(prompt).toContain('schemaVersion: "1.1"')
  })
})
