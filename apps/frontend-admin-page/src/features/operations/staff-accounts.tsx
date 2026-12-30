// 관리자 설정에서 직원 계정을 등록하고 역할·활성 상태·알림 번호·로그인 세션을 관리합니다.
import { useEffect, useId, useState } from 'react';
import type { StaffAccountDTO } from '@manspick/contracts';
import type { StaffRole } from '@manspick/domain';
import { Button, Loading, Notice, Panel, Switch } from '@manspick/design-system/components';
import { Dialog, SelectField, SettingRow, TextField } from '@manspick/design-system/patterns';
import { api, ApiError } from '@manspick/web/client';
import { roles } from '../workspace/model';
import { PageHeading } from '../workspace/page-heading';
import styles from './management.module.css';

type Draft =
  | {
      kind: 'create';
      name: string;
      email: string;
      username: string;
      password: string;
      phone: string;
      role: StaffRole;
    }
  | { kind: 'edit'; account: StaffAccountDTO; role: StaffRole; active: boolean }
  | { kind: 'phone'; account: StaffAccountDTO; phone: string }
  | { kind: 'revoke'; account: StaffAccountDTO };

const roleOptions = roles
  .filter(({ id }) => id !== 'admin')
  .map(({ id, label }) => ({ value: id, label }));

export function StaffAccounts({
  actorId,
  standalone = false,
  readOnly = false,
}: {
  actorId: string;
  standalone?: boolean;
  readOnly?: boolean;
}) {
  const formId = useId();
  const [accounts, setAccounts] = useState<StaffAccountDTO[]>();
  const [revision, setRevision] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [saveError, setSaveError] = useState<ApiError | Error>();
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<Draft>();

  useEffect(() => {
    const controller = new AbortController();
    api<StaffAccountDTO[]>('/staff', { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setAccounts(result);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setLoadError((cause as Error).message);
      });
    return () => controller.abort();
  }, [revision]);

  function reload() {
    setDraft(undefined);
    setSaveError(undefined);
    setLoadError('');
    setAccounts(undefined);
    setRevision((previous) => previous + 1);
  }

  function open(next: Draft) {
    setSaveError(undefined);
    setFeedback('');
    setDraft(next);
  }

  async function submit() {
    if (readOnly || !draft || busy) return;
    setBusy(true);
    setSaveError(undefined);
    const path =
      draft.kind === 'create' ? '/staff' : `/staff/${encodeURIComponent(draft.account.id)}`;
    try {
      const body =
        draft.kind === 'create'
          ? {
              name: draft.name,
              email: draft.email,
              username: draft.username.trim(),
              password: draft.password,
              role: draft.role,
              ...(draft.phone.trim() && { phone: draft.phone.trim() }),
            }
          : draft.kind === 'edit'
            ? { role: draft.role, active: draft.active, version: draft.account.version }
            : draft.kind === 'phone'
              ? { phone: draft.phone.trim(), version: draft.account.version }
              : { version: draft.account.version };
      const saved = await api<StaffAccountDTO>(
        draft.kind === 'revoke'
          ? `${path}/revoke-sessions`
          : draft.kind === 'phone'
            ? `${path}/phone`
            : path,
        { method: 'POST', body: JSON.stringify(body) },
      );
      setAccounts((current = []) =>
        draft.kind === 'create'
          ? [...current, saved]
          : current.map((account) => (account.id === saved.id ? saved : account)),
      );
      setFeedback(
        draft.kind === 'revoke'
          ? '이 계정의 모든 로그인 세션을 종료했습니다.'
          : draft.kind === 'phone'
            ? '알림 수신 번호를 저장했습니다.'
            : '직원 계정을 저장했습니다.',
      );
      setDraft(undefined);
    } catch (cause) {
      setSaveError(cause as Error);
    } finally {
      setBusy(false);
    }
  }

  const title =
    draft?.kind === 'create'
      ? '직원 계정 등록'
      : draft?.kind === 'revoke'
        ? '모든 세션 종료'
        : draft?.kind === 'phone'
          ? '알림 수신 번호'
          : '직원 계정 편집';
  const conflict =
    draft?.kind !== 'create' && saveError instanceof ApiError && saveError.status === 409;
  const addAccount = !readOnly && (
    <Button
      size="sm"
      disabled={!accounts || busy}
      onClick={() =>
        open({
          kind: 'create',
          name: '',
          email: '',
          username: '',
          password: '',
          phone: '',
          role: 'staff',
        })
      }
    >
      직원 추가
    </Button>
  );

  return (
    <div className={standalone ? styles.screen : styles.form}>
      {standalone ? (
        <PageHeading title={readOnly ? '직원 목록' : '직원 계정 관리'} actions={addAccount} />
      ) : (
        <div className={styles.cardHeading}>
          <h2>직원 계정</h2>
          {addAccount}
        </div>
      )}
      {loadError && (
        <Notice tone="error">
          {loadError}{' '}
          <Button size="sm" variant="ghost" onClick={reload}>
            다시 불러오기
          </Button>
        </Notice>
      )}
      {feedback && <Notice tone="success">{feedback}</Notice>}
      {!draft && saveError && <Notice tone="error">{saveError.message}</Notice>}
      {accounts?.length ? (
        <Panel role="list" aria-label="직원 계정 목록" className={styles.staffList}>
          {accounts.map((account) => (
            <SettingRow
              role="listitem"
              key={account.id}
              label={account.name}
              description={[
                account.username,
                account.email,
                account.phoneMasked ? `알림 ${account.phoneMasked}` : '알림 번호 없음',
              ]
                .filter(Boolean)
                .join(' · ')}
              value={`${account.isCeo ? '대표' : roleOptions.find(({ value }) => value === account.role)?.label} · ${account.active ? '활성' : '비활성'}`}
              actions={
                readOnly ? (
                  account.id === actorId ? (
                    '내 계정'
                  ) : undefined
                ) : account.id === actorId ? (
                  <div className={styles.inlineActions}>
                    <span>내 계정</span>
                    <PhoneButton account={account} busy={busy} onOpen={open} />
                  </div>
                ) : account.isCeo ? undefined : (
                  <div className={styles.inlineActions}>
                    <PhoneButton account={account} busy={busy} onOpen={open} />
                    {!account.fixedDemoLogin && (
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`${account.name} 편집`}
                        disabled={busy}
                        onClick={() =>
                          open({
                            kind: 'edit',
                            account,
                            role: account.role,
                            active: account.active,
                          })
                        }
                      >
                        편집
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`${account.name} 모든 세션 종료`}
                      disabled={busy}
                      onClick={() => open({ kind: 'revoke', account })}
                    >
                      세션 종료
                    </Button>
                  </div>
                )
              }
            />
          ))}
        </Panel>
      ) : accounts ? (
        <Notice>등록된 직원이 없습니다.</Notice>
      ) : (
        !loadError && <Loading />
      )}
      <Dialog
        open={!readOnly && Boolean(draft)}
        onOpenChange={(next) => {
          if (!next) {
            setSaveError(undefined);
            setDraft(undefined);
          }
        }}
        title={title}
        description={draft && draft.kind !== 'create' ? draft.account.name : undefined}
        actions={
          conflict ? (
            <Button type="button" variant="secondary" onClick={reload}>
              최신 상태 불러오기
            </Button>
          ) : (
            <Button
              type="submit"
              form={formId}
              variant={draft?.kind === 'revoke' ? 'danger' : 'primary'}
              loading={busy}
            >
              {draft?.kind === 'revoke'
                ? '모든 세션 종료'
                : draft?.kind === 'phone'
                  ? '번호 저장'
                  : '계정 저장'}
            </Button>
          )
        }
      >
        {draft && (
          <form
            id={formId}
            className={styles.form}
            onSubmit={(event) => {
              event.preventDefault();
              if (!conflict) void submit();
            }}
          >
            {draft.kind === 'create' && (
              <>
                {/* Figma A0: 관리자가 디렉터·운영 직원 계정을 먼저 만들고 아이디를 직접 전달합니다. */}
                <p className={styles.muted}>
                  직원이 쓸 아이디와 초기 비밀번호를 만들어요. 회사 이메일을 함께 등록하면 이메일
                  로그인 링크도 받을 수 있어요.
                </p>
                <TextField
                  label="이름"
                  value={draft.name}
                  required
                  disabled={busy}
                  onValueChange={(name) => setDraft({ ...draft, name })}
                />
                <TextField
                  label="회사 이메일"
                  type="email"
                  value={draft.email}
                  required
                  maxLength={254}
                  disabled={busy}
                  onValueChange={(email) => setDraft({ ...draft, email })}
                />
                <TextField
                  label="로그인 아이디"
                  hint="영문 또는 숫자로 시작하는 3~40자. 점, 밑줄, 하이픈을 사용할 수 있습니다."
                  minLength={3}
                  maxLength={40}
                  value={draft.username}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  disabled={busy}
                  onValueChange={(username) => setDraft({ ...draft, username })}
                />
                <TextField
                  label="초기 비밀번호"
                  type="password"
                  value={draft.password}
                  hint="8~128자로 입력하세요. 직원이 로그인한 뒤 변경할 수 있습니다."
                  autoComplete="new-password"
                  required
                  minLength={8}
                  maxLength={128}
                  disabled={busy}
                  onValueChange={(password) => setDraft({ ...draft, password })}
                />
                <TextField
                  label="알림톡 수신 휴대전화 (선택)"
                  type="tel"
                  inputMode="tel"
                  autoComplete="off"
                  hint="배정·일정 확정 알림톡을 받을 010 번호입니다. 나중에 등록할 수도 있습니다."
                  maxLength={20}
                  value={draft.phone}
                  disabled={busy}
                  onValueChange={(phone) => setDraft({ ...draft, phone })}
                />
              </>
            )}
            {draft.kind === 'phone' && (
              <>
                <TextField
                  label="휴대전화 번호"
                  type="tel"
                  inputMode="tel"
                  autoComplete="off"
                  hint={`현재 ${draft.account.phoneMasked ?? '등록된 번호 없음'} · 비워서 저장하면 번호를 지웁니다.`}
                  maxLength={20}
                  value={draft.phone}
                  disabled={busy}
                  onValueChange={(phone) => setDraft({ ...draft, phone })}
                />
                <Notice>번호만 바꾸며 로그인 세션은 유지됩니다.</Notice>
              </>
            )}
            {(draft.kind === 'create' || draft.kind === 'edit') && (
              <SelectField
                label="역할"
                value={draft.role}
                options={roleOptions}
                disabled={busy}
                onValueChange={(role) => setDraft({ ...draft, role: role as StaffRole })}
              />
            )}
            {draft.kind === 'edit' && (
              <>
                <Switch
                  label="계정 활성"
                  checked={draft.active}
                  disabled={busy}
                  onCheckedChange={(active) => setDraft({ ...draft, active })}
                />
                <Notice>역할 또는 상태를 바꾸면 기존 세션과 로그인 링크가 만료됩니다.</Notice>
              </>
            )}
            {draft.kind === 'revoke' && (
              <Notice tone="warning">
                모든 기기에서 로그아웃되고 기존 로그인 링크도 사용할 수 없게 됩니다.
              </Notice>
            )}
            {draft.kind === 'create' && (
              <Notice>
                관리자 역할은 여기서 만들 수 없어요. 지금은 아이디·초기 비밀번호를 운영 담당자가
                직접 전달해요.
              </Notice>
            )}
            {saveError && <Notice tone="error">{saveError.message}</Notice>}
          </form>
        )}
      </Dialog>
    </div>
  );
}

function PhoneButton({
  account,
  busy,
  onOpen,
}: {
  account: StaffAccountDTO;
  busy: boolean;
  onOpen: (draft: Draft) => void;
}) {
  return (
    <Button
      size="sm"
      variant="ghost"
      aria-label={`${account.name} 알림 번호`}
      disabled={busy}
      onClick={() => onOpen({ kind: 'phone', account, phone: '' })}
    >
      알림 번호
    </Button>
  );
}
