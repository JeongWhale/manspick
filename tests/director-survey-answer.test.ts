// 디렉터 촬영 당일 화면이 설문의 촬영 목적(purposes 배열)을 저장 형식대로 읽는지 확인합니다.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { surveyAnswer } from '../apps/frontend-admin-page/src/features/director/survey-answer.ts';

test('survey answers join stored purpose arrays and fall back only when nothing was chosen', () => {
  assert.equal(surveyAnswer(['데이팅', 'SNS']), '데이팅 · SNS');
  assert.equal(surveyAnswer(['비즈니스']), '비즈니스');
  assert.equal(surveyAnswer([]), '미입력');
  assert.equal(surveyAnswer(['', '  ']), '미입력');
  assert.equal(surveyAnswer(undefined), '미입력');
  assert.equal(surveyAnswer(null), '미입력');
  assert.equal(surveyAnswer('캐주얼'), '캐주얼');
});

test('field checklist reads the purposes key the customer survey saves', async () => {
  const source = await readFile(
    new URL(
      '../apps/frontend-admin-page/src/features/director/field-checklist.tsx',
      import.meta.url,
    ),
    'utf8',
  );
  assert.match(source, /surveyAnswer\(shoot\.survey\?\.answers\.purposes\)/);
  assert.doesNotMatch(source, /answers\.purpose\b/);
});
