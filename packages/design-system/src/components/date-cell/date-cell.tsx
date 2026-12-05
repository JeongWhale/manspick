// 날짜 한 칸의 선택 상태를 표시하는 공통 컴포넌트입니다.
import type { ButtonHTMLAttributes } from 'react';
import styles from './date-cell.module.css';

export type DateCellProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
  day: number | string;
  selected?: boolean;
  today?: boolean;
  todayLabel?: string;
  marker?: boolean;
  caption?: string;
};

export function DateCell({
  day,
  selected = false,
  today = false,
  todayLabel,
  marker = false,
  caption,
  className = '',
  ...props
}: DateCellProps) {
  const todayCaption = today && todayLabel;
  const visibleLabel = [String(day), todayCaption, caption].filter(Boolean).join(' ');
  return (
    <button
      {...props}
      type="button"
      aria-label={props['aria-label'] ? `${visibleLabel} · ${props['aria-label']}` : undefined}
      className={`${styles.dateCell} ${className}`}
      aria-pressed={selected}
      aria-current={today ? 'date' : undefined}
      data-selected={selected || undefined}
      data-contrast-exception={selected ? 'figma-blue500' : undefined}
    >
      <span>{day}</span>
      {todayCaption && <span className={styles.caption}> {todayCaption}</span>}
      {caption && <span className={styles.caption}> {caption}</span>}
      {(marker || (today && !todayLabel)) && (
        <span className={styles.dateMarker} aria-hidden="true" />
      )}
    </button>
  );
}
