// 앱에서 정한 업무 단계의 이름과 색상을 표시하는 공통 컴포넌트입니다.
import type { HTMLAttributes } from 'react';
import styles from './stage-badge.module.css';

export const stageBadgePresets = [
  { stage: 1, label: '예약 및 결제 완료', tone: 'neutral' },
  { stage: 2, label: '촬영 준비중', tone: 'blue' },
  { stage: 3, label: '촬영 당일', tone: 'amber' },
  { stage: 4, label: '촬영 완료', tone: 'purple' },
  { stage: 5, label: '보정 및 전달 완료', tone: 'pink' },
  { stage: 6, label: '후기 및 설문 완료', tone: 'green' },
] as const;
export type StageBadgeTone = (typeof stageBadgePresets)[number]['tone'] | 'cyan';
export type StageBadgeProps = HTMLAttributes<HTMLSpanElement> & {
  stage: (typeof stageBadgePresets)[number]['stage'];
  label: string;
  tone?: StageBadgeTone;
};

export function StageBadge({ stage, label, tone, className = '', ...props }: StageBadgeProps) {
  const preset = stageBadgePresets[stage - 1];
  return (
    <span
      {...props}
      className={`${styles.stageBadge} ${className}`}
      data-tone={tone ?? preset.tone}
    >
      <span className={styles.stageDot} aria-hidden="true" />
      {stage} · {label}
    </span>
  );
}
