import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'

const sample = JSON.parse(readFileSync('src/data/sample.json', 'utf8'))

test.describe('v1.0.0 QA Audit — 기존 테스트에서 놓친 실사용 결함 재현', () => {
  test('QA-01: 초안 작업실에서 저장한 기록에 동일 reportId의 ChatGPT 분석 결과를 병합/갱신할 수 있어야 한다', async ({ page }) => {
    await page.goto('./')
    await page.getByRole('button', { name: '초안 작업실', exact: true }).click()
    await page.getByRole('button', { name: '가상 CLOVA 예시 넣기' }).click()
    await page.getByRole('button', { name: '요청문 미리보기' }).click()
    const promptText = await page.locator('pre').innerText()
    const jsonStart = promptText.indexOf('{')
    const draftJson = JSON.parse(promptText.slice(jsonStart))

    // 1) 사용자가 초안 전사본을 먼저 면접 기록에 저장
    await page.getByRole('button', { name: '전사본만 면접 기록에 바로 저장' }).click()
    await expect(page.getByRole('tab', { name: /화자별 전사본/ })).toBeVisible()

    // 2) 이후 ChatGPT가 같은 reportId로 평가를 채워준 JSON 1.1을 가져오려 시도
    const evaluated = structuredClone(draftJson)
    evaluated.evaluations = [
      {
        participantId: evaluated.participants.find((p: { role: string }) => p.role === '응시자').participantId,
        questionId: evaluated.questions[0].questionId,
        strengths: '활력징후를 먼저 확인한 점이 좋습니다.',
      },
    ]

    await page.getByRole('button', { name: '← 면접 목록' }).click()
    await page.getByRole('button', { name: '+ 보고서 가져오기' }).click()
    await page.getByLabel('JSON 붙여넣기').fill(JSON.stringify(evaluated))
    await page.getByRole('button', { name: '검증 및 미리보기' }).click()

    // 기대 동작: 기존 초안 기록에 평가를 갱신/병합할 수 있어야 함 (현재는 '이미 가져온 reportId입니다.'로 차단됨)
    await expect(page.getByRole('button', { name: /기존 기록 업데이트|가져오기 완료/ })).toBeVisible({ timeout: 2000 })
  })

  test('QA-02: 초안 작업실과 모의연습 타이머는 다른 탭을 다녀와도 작성 중인 내용이 유실되지 않아야 한다', async ({ page }) => {
    await page.goto('./')
    await page.getByRole('button', { name: '모의연습', exact: true }).click()
    await page.getByLabel('답변 핵심 메모 (키워드 · 자가 점검)').fill('중요한 연습 메모')

    // 다른 탭을 잠깐 확인하고 복귀
    await page.getByRole('button', { name: '대시보드', exact: true }).click()
    await page.getByRole('button', { name: '모의연습', exact: true }).click()

    // 기대 동작: 작성 중이던 메모가 유지되어야 함 (현재는 언마운트로 즉시 유실됨)
    await expect(page.getByLabel('답변 핵심 메모 (키워드 · 자가 점검)')).toHaveValue('중요한 연습 메모', { timeout: 2000 })
  })

  test('QA-03: 초안 작업실에서 반복 저장해도 동일 응시자를 기존 사람에 연결할 수 있어 중복 등록되지 않아야 한다', async ({ page }) => {
    await page.goto('./')
    // 기존 사람 '참석자 2'를 미리 등록
    await page.getByRole('button', { name: '사람', exact: true }).click()
    await page.getByLabel('이름', { exact: true }).fill('참석자 2')
    await page.getByRole('button', { name: '추가', exact: true }).click()

    // 초안 작업실에서 예시를 면접 기록에 저장
    await page.getByRole('button', { name: '초안 작업실', exact: true }).click()
    await page.getByRole('button', { name: '가상 CLOVA 예시 넣기' }).click()
    await page.getByRole('button', { name: '전사본만 면접 기록에 바로 저장' }).click()

    // 사람 탭으로 이동 시 '참석자 2'가 1명만 있어야 함 (현재는 기존 사람과 무관하게 2명 중복 생성됨)
    await page.getByRole('button', { name: '사람', exact: true }).click()
    await expect(page.getByRole('button', { name: '참석자 2', exact: true })).toHaveCount(1, { timeout: 2000 })
  })

  test('QA-04: 모의연습 메모를 초안 작업실로 보낼 때 가짜 시각을 생성하지 않아야 한다', async ({ page }) => {
    await page.goto('./')
    await page.getByRole('button', { name: '모의연습', exact: true }).click()
    await page.getByLabel('답변 핵심 메모 (키워드 · 자가 점검)').fill('환자 의식 및 혈압 확인')
    await page.getByRole('button', { name: '연습 메모 → 초안 작업실로 보내기' }).click()

    await page.getByRole('button', { name: '요청문 미리보기' }).click()
    const promptText = await page.locator('pre').innerText()
    // 기대 동작: 실제 녹음이 아니므로 startTime 가짜 시각("00:00", "00:10")이 생성되지 않아야 함
    expect(promptText).not.toContain('"startTime": "00:10"')
  })

  test('QA-05: 면접관 역할로만 연결된 사람은 누적 성장 요약에서 응시자 통계로 오집계되지 않아야 한다', async ({ page }) => {
    const backup = {
      kind: 'nurse-interview-lab-backup',
      schemaVersion: '1.0',
      people: [{ personId: 'p-interviewer', name: '김면접관', alias: '' }],
      reports: [
        {
          report: sample,
          links: { i: 'p-interviewer' },
          displayTitle: null,
          modifiedAt: '2026-11-02T00:00:00.000Z',
        },
      ],
    }
    await page.goto('./')
    await page.getByRole('button', { name: '설정', exact: true }).click()
    page.once('dialog', d => d.accept())
    await page.getByLabel('전체 백업 복원').setInputFiles({
      name: 'interviewer-only.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(backup)),
    })

    await page.getByRole('button', { name: '사람', exact: true }).click()
    await page.getByRole('button', { name: '김면접관', exact: true }).click()
    // 기대 동작: 면접관 역할만 있는 경우 응시자 누적 성장 요약(답변 발화 수)에 집계되지 않아야 함
    await expect(page.getByRole('heading', { name: /누적 성장 요약/ })).toHaveCount(0, { timeout: 2000 })
  })
})
