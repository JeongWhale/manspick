// 랜딩 결제 흐름(패키지·로그인·결제)에서 지금 단계와 남은 단계를 보여주는 공통 컴포넌트입니다.
import type { HTMLAttributes } from 'react';
// Figma FlowStepper의 완료 체크(570:379) 원본 SVG입니다.
import checkMark from './flow-check.svg?url&no-inline';
import styles from './flow-stepper.module.css';

export type FlowStepperProps = HTMLAttributes<HTMLElement> & {
  steps: readonly string[];
  /** 1부터 세는 현재 단계입니다. */
  current: number;
  /** 위쪽 왼편 안내 문구입니다. 없으면 남은 단계 수로 만듭니다. */
  summary?: string;
};

export function FlowStepper({
  steps,
  current,
  summary,
  className = '',
  ...props
}: FlowStepperProps) {
  const total = Math.max(1, steps.length);
  const value = Math.max(1, Math.min(total, current));
  const remaining = total - value;
  return (
    <nav {...props} className={`${styles.flowStepper} ${className}`} aria-label="결제 진행 단계">
      <div className={styles.top}>
        <span>
          {summary ?? (remaining ? `결제까지 ${remaining}단계 남았어요` : '마지막 단계예요')}
        </span>
        <span className={styles.count}>
          {value} / {total}
        </span>
      </div>
      <ol className={styles.steps}>
        {steps.map((label, index) => {
          const position = index + 1;
          const state = position < value ? 'done' : position === value ? 'current' : 'next';
          return (
            <li
              key={label}
              className={styles.step}
              data-state={state}
              aria-current={state === 'current' ? 'step' : undefined}
            >
              <span className={styles.row} aria-hidden="true">
                <span className={styles.line} data-hidden={index === 0 || undefined} />
                <span
                  className={styles.dot}
                  data-contrast-exception={state === 'current' ? 'figma-blue500' : undefined}
                >
                  {state === 'done' ? (
                    // eslint-disable-next-line @next/next/no-img-element -- 디자인 시스템은 Next 런타임에 의존하지 않습니다.
                    <img src={checkMark} width={12} height={12} alt="" />
                  ) : (
                    position
                  )}
                </span>
                <span className={styles.line} data-hidden={position === total || undefined} />
              </span>
              <span className={styles.label}>
                {label}
                {state === 'done' && <span className={styles.visuallyHidden}> 완료</span>}
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
