// 로그인한 직원이 현재 비밀번호를 확인하고 새 비밀번호로 변경합니다.
import { useState, type FormEvent } from 'react';
import { Button, Notice, Panel } from '@manspick/design-system/components';
import { TextField } from '@manspick/design-system/patterns';
import { api } from '@manspick/web/client';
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
    <Panel>
      <form className={styles.passwordForm} onSubmit={submit}>
        <h2>비밀번호 변경</h2>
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
          hint="8~128자로 입력하세요."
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
        <Button type="submit" disabled={busy} loading={busy}>
          비밀번호 변경
        </Button>
      </form>
    </Panel>
  );
}
