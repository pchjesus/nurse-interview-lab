import { test, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'

test('사이드바 접기/펼치기와 CLOVA 초안 작업실 흐름이 동작한다', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('./')

  const collapseBtn = page.getByRole('button', { name: '사이드바 접기' })
  await expect(collapseBtn).toBeVisible()
  await collapseBtn.click()
  await expect(page.getByRole('button', { name: '사이드바 펼치기' })).toBeVisible()
  await page.getByRole('button', { name: '사이드바 펼치기' }).click()
  await expect(page.getByRole('button', { name: '사이드바 접기' })).toBeVisible()

  await page.getByRole('button', { name: '초안 작업실', exact: true }).click()
  await page.getByRole('button', { name: '가상 CLOVA 예시 넣기' }).click()
  await expect(page.getByRole('heading', { name: /화자 역할 지정 \(3명\)/ })).toBeVisible()
  await expect(page.getByRole('heading', { name: /질문 목록 \(2개\)/ })).toBeVisible()

  await page.getByRole('button', { name: '요청문 미리보기' }).click()
  await expect(page.locator('pre')).toContainText('schemaVersion: "1.1"')

  await page.getByRole('button', { name: '전사본만 면접 기록에 바로 저장' }).click()
  await expect(page.getByRole('tab', { name: /화자별 전사본/ })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByText('불명확').first()).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('발화 ID 양방향 이동과 검색 하이라이트 및 누적 성장 요약이 동작한다', async ({ page }) => {
  await page.goto('./')
  await page.getByRole('button', { name: '가상 데이터로 연습' }).click()
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: '면접 기록', exact: true }).click()
  await page.getByLabel('제목 검색').fill('가상')
  await expect(page.locator('mark.search-hit')).toContainText('가상')
  await page.getByRole('button', { name: '검색·필터 초기화' }).click()
  await expect(page.locator('mark.search-hit')).toHaveCount(0)

  await page.getByRole('button', { name: '가상 면접 예시 · 실제 임상 근거 아님' }).click()
  await page.getByRole('button', { name: /u1 ↗ 전사본에서 보기/ }).click()
  await expect(page.getByRole('tab', { name: /화자별 전사본/ })).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('.utterance.is-highlighted')).toBeVisible()

  await page.getByRole('button', { name: '사람', exact: true }).click()
  await page.getByRole('button', { name: '가상 응시자 A' }).click()
  await expect(page.getByRole('heading', { name: /누적 성장 요약/ })).toBeVisible()
  await expect(page.getByRole('heading', { name: '반복 · 누적 강점' })).toBeVisible()
})

test('모의연습 타이머 메모를 초안 작업실로 보내고 누적 성장 PDF를 내려받는다', async ({ page }, info) => {
  await page.goto('./')
  await page.getByRole('button', { name: '모의연습', exact: true }).click()
  await page.getByLabel('답변 핵심 메모 (키워드 · 자가 점검)').fill('활력징후 확인 후 의사 보고')
  await page.getByRole('button', { name: '연습 메모 → 초안 작업실로 보내기' }).click()
  await expect(page.getByRole('heading', { name: '초안 작업실' })).toBeVisible()
  await expect(page.getByRole('heading', { name: /화자 역할 지정/ })).toBeVisible()

  await page.getByRole('button', { name: '대시보드', exact: true }).click()
  await page.getByRole('button', { name: '가상 데이터로 연습' }).click()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '사람', exact: true }).click()
  await page.getByRole('button', { name: '가상 응시자 A' }).click()

  const dlPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: '누적 성장 PDF 다운로드' }).click()
  const dl = await dlPromise
  expect(dl.suggestedFilename()).toContain('누적성장리포트')
  const pdfPath = info.outputPath('growth.pdf')
  await dl.saveAs(pdfPath)
  const text = execFileSync('pdftotext', ['-layout', pdfPath, '-'], { encoding: 'utf8' })
  expect(text).toContain('가상 응시자 A')
  expect(text).toContain('누적 성장 리포트')
})


