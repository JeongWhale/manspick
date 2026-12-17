// 로그인한 직원이 현재 비밀번호를 확인하고 새 비밀번호로 바꿉니다(Figma A1-c).
import { useState, type FormEvent } from 'react';
import { Button, Notice } from '@manspick/design-system/components';
import { TextField } from '@manspick/design-system/patterns';
import { api } from '@manspick/web/client';
import { SecurityNote } from './staff-login';
import styles from './staff-login.module.css';

export function ChangePassword({ onChanged }: { onChanged: () => void }) {
  const [currentPassword, setCurrent] = useState('');
  const [newPassword, setNew] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (newPassword !== confirmation) {
      setError('새 비밀번호와 확인 입력이 일치하지 않습니다.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api('/auth/staff/password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      onChanged();
    } catch (cause) {
      setError((cause as Error).message);
      setBusy(false);
    }
  }

  return (
    <section className={styles.password} aria-labelledby="change-password-title">
      <div className={styles.passwordIntro}>
        <h2 id="change-password-title" className={styles.passwordTitle}>
          비밀번호 바꾸기
        </h2>
        <p className={styles.lead}>8~128자로 입력하세요. 현재 비밀번호와 같으면 안 돼요.</p>
      </div>
      <form className={styles.passwordForm} onSubmit={submit}>
        <TextField
          label="현재 비밀번호"
          type="password"
          autoComplete="current-password"
          required
          value={currentPassword}
          onValueChange={setCurrent}
        />
        <TextField
          label="새 비밀번호"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          maxLength={128}
          value={newPassword}
          onValueChange={setNew}
        />
        <TextField
          label="새 비밀번호 확인"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          maxLength={128}
          value={confirmation}
          onValueChange={setConfirmation}
        />
        {error && <Notice tone="error">{error}</Notice>}
        <Button type="submit" size="lg" fullWidth disabled={busy} loading={busy}>
          비밀번호 바꾸기
        </Button>
      </form>
      <SecurityNote icon="solar/shield-check-bold">
        바꾸면 이 기기를 포함한 모든 로그인과 남은 이메일 링크가 끊겨요. 새 비밀번호로 다시
        로그인하세요.
      </SecurityNote>
    </section>
  );
}
