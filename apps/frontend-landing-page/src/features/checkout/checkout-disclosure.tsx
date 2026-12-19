// Figma ⑦ 접힘/펼침 카드(587:626·587:686)입니다. 접혀 있어도 요약 한 줄과 아래 줄(금액 등)은 보입니다.
'use client';

import { useId, useState, type ReactNode } from 'react';
import { Icon } from '@manspick/design-system/icons';
import styles from './checkout.module.css';

export function CheckoutDisclosure({
  title,
  summary,
  footer,
  children,
  className = '',
}: {
  title: string;
  summary: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const panel = useId();
  return (
    <section className={`${styles.card} ${styles.disclosure} ${className}`} aria-label={title}>
      {/* 다른 카드처럼 제목(h2)으로 찾을 수 있게 하고, 그 안의 버튼이 펼침을 맡습니다. */}
      <h2 className={styles.disclosureHeading}>
        <button
          type="button"
          className={styles.disclosureHeader}
          aria-expanded={open}
          aria-controls={panel}
          onClick={() => setOpen((value) => !value)}
        >
          <span className={styles.cardTitle}>{title}</span>
          <span className={styles.disclosureToggle}>
            {open ? '접기' : '자세히'}
            <Icon name="solar/alt-arrow-down-linear" size={16} />
          </span>
        </button>
      </h2>
      {!open && <p className={styles.disclosureSummary}>{summary}</p>}
      <div id={panel} hidden={!open} className={styles.disclosureBody}>
        {children}
      </div>
      {footer}
    </section>
  );
}
