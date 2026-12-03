// 날짜 한 칸의 선택 상태를 표시하는 공통 컴포넌트입니다.
import type { ButtonHTMLAttributes } from 'react';
import styles from './date-cell.module.css';

export type DateCellProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
  day: number | string;
  selected?: boolean;
  today?: boolean;
  marker?: boolean;
  caption?: string;
};

export function DateCell({
  day,
  selected = false,
  today = false,
  marker = false,
  caption,
  className = '',
  ...props
}: DateCellProps) {
  const visibleLabel = caption ? `${day} ${caption}` : String(day);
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
      {caption && <span className={styles.caption}> {caption}</span>}
      {(marker || today) && <span className={styles.dateMarker} aria-hidden="true" />}
    </button>
  );
}
