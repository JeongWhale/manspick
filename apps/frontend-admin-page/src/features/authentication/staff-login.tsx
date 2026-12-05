// 직원 아이디와 비밀번호로 로그인하고 설정된 환경에서 이메일 링크와 시연 계정을 지원합니다.
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { StaffRole } from '@manspick/domain';
import type { StaffLoginOptionsDTO } from '@manspick/contracts';
import { Button, Notice } from '@manspick/design-system/components';
import { TextField } from '@manspick/design-system/patterns';
import { api } from '@manspick/web/client';
import { roles } from '../workspace/model';
import styles from './staff-login.module.css';

type Props = {
  busy: boolean;
  error: string;
  token: string;
  onLogin: (username: string, password: string) => Promise<void>;
  onDemoLogin: (role: StaffRole) => Promise<void>;
  notice?: string;
};

const showTestAccounts =
  process.env.NODE_ENV === 'development' && process.env.NEXT_PUBLIC_SHOW_TEST_ACCOUNTS !== 'false';

const publicAccounts = roles.map(({ id, label }) => ({
  name: label,
  username: id === 'admin' ? 'ceo' : id,
}));

function subscribeToLink(notify: () => void) {
  window.addEventListener('hashchange', notify);
  return () => window.removeEventListener('hashchange', notify);
}

export function useStaffLoginToken() {
  return useSyncExternalStore(
    subscribeToLink,
    () => new URLSearchParams(window.location.hash.slice(1)).get('staffToken') ?? '',
    () => '',
  );
}

export function StaffLogin({ busy, error, onLogin, onDemoLogin, token, notice }: Props) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [emailLogin, setEmailLogin] = useState(false);
  const [options, setOptions] = useState<StaffLoginOptionsDTO>();
  const accounts = options?.fixtureAccounts
    ? publicAccounts
    : showTestAccounts && options?.localTestAccounts;
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    api<StaffLoginOptionsDTO>('/auth/staff/options', { signal: controller.signal })
      .then(setOptions)
      .catch(() => {
        if (!controller.signal.aborted) setOptions({ demo: false, email: false });
      });
    return () => controller.abort();
  }, []);

  function clearLink() {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    window.dispatchEvent(new Event('hashchange'));
    setMessage('');
  }

  async function submit() {
    setSubmitting(true);
    setMessage('');
    setSent(false);
    try {
      if (token) {
        await api('/auth/staff/confirm', { method: 'POST', body: JSON.stringify({ token }) });
        clearLink();
        window.location.reload();
      } else {
        await api('/auth/staff/request', { method: 'POST', body: JSON.stringify({ email }) });
        setSent(true);
      }
    } catch (cause) {
      setMessage((cause as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main id="main" className={styles.login} aria-busy={busy || submitting || undefined}>
      <h1>직원 로그인</h1>
      {notice && <Notice tone="success">{notice}</Notice>}
      {!(emailLogin || token) && (
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            if (!busy) void onLogin(username.trim(), password);
          }}
        >
          <TextField
            label="아이디"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            value={username}
            onValueChange={setUsername}
            required
          />
          <TextField
            label="비밀번호"
            type="password"
            autoComplete="current-password"
            value={password}
            onValueChange={setPassword}
            required
          />
          <Button type="submit" loading={busy} disabled={busy}>
            로그인
          </Button>
          {accounts && accounts.length > 0 ? (
            <table className={styles.testAccounts}>
              <caption>
                {options?.staffWorkspace === 'demo'
                  ? '가상 데이터로 역할별 업무 체험하기'
                  : options?.fixtureAccounts
                    ? '가상 예약으로 체험하기'
                    : '테스트 계정'}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{options?.fixtureAccounts ? '역할' : '직원'}</th>
                  <th scope="col">아이디</th>
                  <th scope="col">{options?.fixtureAccounts ? '비밀번호' : '초기 비밀번호'}</th>
                </tr>
              </thead>
              <tbody>
                {accounts.map(({ name, username }) => (
                  <tr key={username}>
                    <th scope="row">{name}</th>
                    <td>{username}</td>
                    <td>{username}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p>
              발급받은 직원 아이디와 비밀번호로 로그인하세요. 계정 발급은 맨즈픽 운영 담당자에게
              문의해 주세요.
            </p>
          )}
        </form>
      )}
      {(emailLogin || token) && (
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          {!token && (
            <TextField
              label="회사 이메일"
              type="email"
              autoComplete="email"
              required
              value={email}
              onValueChange={setEmail}
            />
          )}
          <Button type="submit" loading={submitting} disabled={busy || submitting}>
            {token ? '로그인 계속' : '로그인 링크 받기'}
          </Button>
          {token && (
            <Button
              type="button"
              variant="ghost"
              disabled={submitting}
              onClick={() => {
                setEmailLogin(true);
                clearLink();
              }}
            >
              새 링크 요청
            </Button>
          )}
        </form>
      )}
      {options?.email && !token && (
        <Button
          variant="ghost"
          onClick={() => {
            setEmailLogin(!emailLogin);
            setSent(false);
            setMessage('');
          }}
        >
          {emailLogin ? '아이디로 로그인' : '이메일 링크로 로그인'}
        </Button>
      )}
      {sent && (
        <Notice tone="success">등록된 회사 이메일이라면 로그인 링크를 받을 수 있습니다.</Notice>
      )}
      {message && <Notice tone="error">{message}</Notice>}
      {options?.demo && !token && (
        <details>
          <summary>테스트 계정으로 체험</summary>
          <div className={styles.roles}>
            {roles.map((role) => (
              <Button
                key={role.id}
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  void onDemoLogin(role.id);
                }}
              >
                {role.label}
              </Button>
            ))}
          </div>
        </details>
      )}
      {error && <Notice tone="error">{error}</Notice>}
    </main>
  );
}
