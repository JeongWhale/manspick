// 열림 상태에 따라 대화상자·서랍·아래에서 올라오는 시트를 띄우는 공통 컴포넌트입니다.
'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';
import styles from './dialog.module.css';

export type DialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children?: ReactNode;
  actions?: ReactNode;
  /** sheet: Figma 회원 혜택 바텀시트(613:823)처럼 손잡이와 아래쪽 닫기 문구를 둡니다. */
  presentation?: 'modal' | 'drawer' | 'confirmation' | 'sheet';
  closeLabel?: string;
  className?: string;
};

/** Native showModal provides focus containment, inert background, Escape and focus return. */
export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  actions,
  presentation = 'modal',
  closeLabel = '닫기',
  className = '',
}: DialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      className={`${styles.dialog} ${className}`}
      data-presentation={presentation}
      onClose={(event) => {
        if (event.target === event.currentTarget && open) onOpenChange(false);
      }}
    >
      {presentation === 'sheet' && <div className={styles.grabber} aria-hidden="true" />}
      <div className={styles.dialogHeading}>
        <h2
          id={titleId}
          className={styles.dialogTitle}
          tabIndex={presentation === 'confirmation' ? -1 : undefined}
        >
          {title}
        </h2>
        {presentation !== 'confirmation' && presentation !== 'sheet' && (
          <button type="button" className={styles.dialogClose} onClick={() => onOpenChange(false)}>
            {closeLabel}
          </button>
        )}
      </div>
      <div className={styles.dialogBody}>
        {description && (
          <p id={descriptionId} className={styles.description}>
            {description}
          </p>
        )}
        {children}
      </div>
      {actions && <div className={styles.dialogActions}>{actions}</div>}
      {presentation === 'sheet' && (
        <button type="button" className={styles.sheetClose} onClick={() => onOpenChange(false)}>
          {closeLabel}
        </button>
      )}
    </dialog>
  );
}
