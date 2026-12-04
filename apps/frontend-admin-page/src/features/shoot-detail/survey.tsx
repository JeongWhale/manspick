// 고객 상세에서 기본 정보와 함께 설문 전체 답변과 직원에게 허용된 사진을 보여줍니다.
import Image from 'next/image';
import type { ShootDetail } from '@manspick/contracts';
import { Badge, PhotoTile } from '@manspick/design-system/components';
import { Icon } from '@manspick/design-system/icons';
import { InfoRow } from '@manspick/design-system/patterns';
import { landingAddons } from '@manspick/domain';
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
      ['firstImpression', '첫인사 평가'],
    ],
  },
  {
    title: '스타일과 의상',
    fields: [
      ['style', '원하는 스타일'],
      ['outfits', '준비한 의상'],
      ['height', '키 (cm)'],
      ['weight', '몸무게 (kg)'],
      ['topSize', '상의 사이즈'],
      ['bottomSize', '하의 사이즈'],
      ['shoeSize', '신발 사이즈'],
      ['bodyConcerns', '신체 특징'],
      ['budget', '코디 1세트 예산'],
    ],
  },
  {
    title: '옵션과 동의',
    fields: [
      ['additionalAddonInterest', '추가 희망 옵션'],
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
  ...groups.flatMap(({ fields }) => fields.map(([key]) => key)),
]);

const budgetRanges = new Map([
  [500000, '10만~50만 원'],
  [1500000, '50만~150만 원'],
  [3000000, '150만~300만 원'],
  [5000000, '300만 원 이상'],
]);

function answerText(value: unknown): string {
  if (Array.isArray(value)) return value.map(answerText).join(' · ') || '미입력';
  if (typeof value === 'boolean') return value ? '예' : '아니요';
  if (value && typeof value === 'object') return JSON.stringify(value, null, 2);
  return String(value ?? '').trim() || '미입력';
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
        .join(' · ') || '없음'
    );
  }
  if (key === 'budget' && /^\d+$/.test(String(value))) {
    return budgetRanges.get(Number(value)) ?? money(Number(value));
  }
  if (key === 'firstImpression' && /^[1-5]$/.test(String(value))) return `${value} / 5점`;
  return answerText(value);
}

export function ShootSurvey({ shoot }: { shoot: ShootDetail }) {
  const answers = shoot.survey?.answers ?? {};
  const additionalFields = Object.keys(answers).filter((key) => !knownFields.has(key));
  const sections = [
    ...groups,
    { title: '기타 응답', fields: additionalFields.map((key) => [key, key]) },
  ]
    .map(({ title, fields }) => ({
      title,
      fields: fields.filter(([key]) => Object.hasOwn(answers, key)),
    }))
    .filter(({ fields }) => fields.length);
  const uploads = (shoot.uploads ?? []).filter(
    (upload) => upload.kind === 'survey' || upload.kind === 'outfit',
  );

  return (
    <section className={styles.survey} aria-label="유저 설문 조사">
      <div className={detail.sectionHeading}>
        <h2 className={detail.panelTitle}>
          <Icon name="solar/document-text-bold" size={18} />
          유저 설문 조사
        </h2>
        {shoot.survey && (
          <Badge tone={shoot.survey.submittedAt ? 'green' : 'amber'}>
            {shoot.survey.submittedAt ? '제출 완료' : '작성 중'}
          </Badge>
        )}
      </div>
      {sections.map(({ title, fields }) => (
        <div key={title} className={styles.group}>
          <h3>{title}</h3>
          {fields.map(([key, label]) => (
            <InfoRow
              key={key}
              label={label}
              value={displayAnswer(key, answers[key], shoot.addons)}
              className={styles.answer}
            />
          ))}
        </div>
      ))}
      {!sections.length && (
        <p className={styles.empty}>
          {Object.keys(answers).length
            ? '기본 정보 외에 작성한 답변이 없습니다.'
            : '아직 작성한 설문 답변이 없습니다.'}
        </p>
      )}
      {uploads.length > 0 && (
        <div className={styles.group}>
          <h3>첨부 사진</h3>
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
                      <Image unoptimized width={240} height={320} src={upload.url} alt={label} />
                    }
                  />
                </a>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
