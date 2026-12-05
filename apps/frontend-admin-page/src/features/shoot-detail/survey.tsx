// 고객 상세에서 기본 정보와 함께 설문 전체 답변과 직원에게 허용된 사진을 보여줍니다.
import Image from 'next/image';
import type { ShootDetail } from '@manspick/contracts';
import { Panel, PhotoTile } from '@manspick/design-system/components';
import { InfoRow } from '@manspick/design-system/patterns';
import { koreaDate, landingAddons } from '@manspick/domain';
import { money } from '@manspick/web/format';
import detail from './shoot-detail.module.css';
import styles from './survey.module.css';

const groups = [
  {
    title: '촬영 방향',
    fields: [
      ['purposes', '촬영 목적'],
      ['motivation', '신청 계기'],
      ['concerns', '촬영 고민'],
      ['style', '원하는 스타일'],
    ],
  },
  {
    title: '신체 및 사이즈',
    fields: [
      ['height', '키 (cm)'],
      ['weight', '몸무게 (kg)'],
      ['topSize', '상의 사이즈'],
      ['bottomSize', '하의 사이즈'],
      ['shoeSize', '신발 사이즈'],
      ['bodyConcerns', '신체 특징'],
    ],
  },
  {
    title: '옵션',
    fields: [
      ['budget', '코디 1세트 예산'],
      ['additionalAddonInterest', '추가 희망 옵션'],
    ],
  },
  {
    title: '동의',
    fields: [
      ['reviewParticipation', '후기 혜택 참여'],
      ['portfolioConsent', '포트폴리오 활용 동의'],
      ['marketingConsent', '마케팅 동의'],
      ['safetyRead', '촬영 주의사항 확인'],
    ],
  },
];

const knownFields = new Set([
  'age',
  'occupation',
  'referral',
  'firstImpression',
  ...groups.flatMap(({ fields }) => fields.map(([key]) => key)),
]);

const budgetRanges = new Map([
  [500000, '10만~50만 원'],
  [1500000, '50만~150만 원'],
  [3000000, '150만~300만 원'],
  [5000000, '300만 원 이상'],
]);

function answerText(value: unknown): string | undefined {
  if (Array.isArray(value)) return value.map(answerText).filter(Boolean).join(' · ') || undefined;
  if (typeof value === 'boolean') return value ? '예' : '아니요';
  if (value && typeof value === 'object') return JSON.stringify(value, null, 2);
  return String(value ?? '').trim() || undefined;
}

function displayAnswer(key: string, value: unknown, addons: ShootDetail['addons']) {
  if (key === 'additionalAddonInterest' && Array.isArray(value)) {
    return (
      value
        .map(
          (id) =>
            addons.find((addon) => addon.id === id)?.name ??
            landingAddons.find((addon) => addon.id === id)?.label ??
            answerText(id),
        )
        .filter(Boolean)
        .join(' · ') || '없음'
    );
  }
  if (key === 'budget' && /^\d+$/.test(String(value))) {
    return budgetRanges.get(Number(value)) ?? money(Number(value));
  }
  return answerText(value);
}

export function ShootSurvey({ shoot }: { shoot: ShootDetail }) {
  const submittedAt = shoot.survey?.submittedAt;
  const submittedDate = submittedAt ? new Date(submittedAt) : undefined;
  const answers = shoot.survey?.answers ?? {};
  const additionalFields = Object.keys(answers).filter((key) => !knownFields.has(key));
  const sections = additionalFields.length
    ? [
        ...groups,
        {
          title: '기타 응답',
          fields: additionalFields.map((key) => [key, key === 'outfits' ? '준비한 의상' : key]),
        },
      ]
    : groups;
  const uploads = (shoot.uploads ?? []).filter(
    (upload) => upload.kind === 'survey' || upload.kind === 'outfit',
  );

  return (
    <Panel className={`${detail.profilePanel} ${styles.survey}`} aria-label="고객 설문">
      <header className={styles.header}>
        <h2 className={detail.panelTitle}>고객 설문</h2>
        {submittedDate && Number.isFinite(submittedDate.getTime()) && (
          <time dateTime={submittedAt ?? undefined}>{koreaDate(submittedDate)} 제출</time>
        )}
      </header>
      {submittedAt ? (
        <>
          {sections.map(({ title, fields }) => {
            const rows = fields.map(([key, label]) => ({
              key,
              label,
              value: displayAnswer(key, answers[key], shoot.addons),
            }));
            const missing = rows.filter(({ value }) => value === undefined);
            return (
              <section key={title} className={styles.group}>
                <h3>{title}</h3>
                {rows
                  .filter(({ value }) => value !== undefined)
                  .map(({ key, label, value }) => (
                    <InfoRow key={key} label={label} value={value} className={styles.answer} />
                  ))}
                {missing.length > 0 && (
                  <InfoRow
                    label="미입력"
                    value={missing.map(({ label }) => label).join(' · ')}
                    className={`${styles.answer} ${styles.missing}`}
                  />
                )}
              </section>
            );
          })}
          <div className={styles.group}>
            <h3>첨부 사진</h3>
            {uploads.length ? (
              <div className={styles.photos}>
                {uploads.map((upload, index) => {
                  const label = `${upload.kind === 'survey' ? '설문' : '의상'} 사진 ${index + 1}`;
                  return (
                    <a
                      key={upload.id}
                      href={upload.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`${label} 크게 보기 (새 창)`}
                    >
                      <PhotoTile
                        label={label}
                        footer={label}
                        image={
                          <Image
                            unoptimized
                            width={240}
                            height={320}
                            src={upload.url}
                            alt={label}
                          />
                        }
                      />
                    </a>
                  );
                })}
              </div>
            ) : (
              <p className={styles.empty}>첨부한 사진이 없습니다.</p>
            )}
          </div>
        </>
      ) : (
        <p className={styles.empty}>아직 설문을 제출하지 않았습니다.</p>
      )}
    </Panel>
  );
}
