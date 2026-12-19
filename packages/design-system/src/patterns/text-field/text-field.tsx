// 한 줄 입력과 도움말·오류, 입력칸 오른쪽 보조 동작(인증번호 받기·남은 시간·보기)을 연결하는 공통 컴포넌트입니다.
'use client';

import type { InputHTMLAttributes, ReactNode } from 'react';
import { FieldLayout, type FieldMessages } from '../field-layout/field-layout';
import styles from '../field-layout/text-control.module.css';

export type TextFieldProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'value' | 'defaultValue' | 'onChange'
> &
  FieldMessages & {
    value: string;
    onValueChange: (value: string) => void;
    /** 입력칸 안쪽 오른쪽에 두는 짧은 버튼·남은 시간 등입니다. className은 이때 바깥 상자에 붙습니다. */
    trailing?: ReactNode;
  };

export function TextField({
  label,
  hint,
  error,
  onValueChange,
  trailing,
  className = '',
  ...control
}: TextFieldProps) {
  return (
    <FieldLayout label={label} hint={hint} error={error} styles={styles} control={control}>
      {(attributes) =>
        trailing ? (
          <div className={`${styles.input} ${styles.affixed} ${className}`}>
            <input
              {...control}
              {...attributes}
              className={styles.affixedInput}
              onChange={(event) => onValueChange(event.currentTarget.value)}
            />
            <span className={styles.trailing}>{trailing}</span>
          </div>
        ) : (
          <input
            {...control}
            {...attributes}
            className={`${styles.input} ${className}`}
            onChange={(event) => onValueChange(event.currentTarget.value)}
          />
        )
      }
    </FieldLayout>
  );
}
