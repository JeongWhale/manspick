// 로그인 세션 또는 기존 예약 링크로 본인의 촬영과 설문을 열고, 예약 없는 회원에게는 예약 안내를 보여줍니다.
'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Button,
  ButtonLink,
  EmptyState,
  Loading,
  Notice,
} from '@manspick/design-system/components';
import { TextField } from '@manspick/design-system/patterns';
import { Icon } from '@manspick/design-system/icons';
import { api, action, ApiError } from '@manspick/web/client';
import type {
  CustomerAccountBookingDTO,
  BookingOverviewDTO,
  BookingSurveyDTO,
  AssetDTO,
  SessionDTO,
  ShootDetail,
  ShootAction,
} from '@manspick/contracts';
import { Survey, SurveyComplete } from '../survey';
import { CustomerShell, KakaoButton, kakaoChannelUrl } from '../shell';
import { CustomerHome } from './customer-home';
import { PreparationView, PlanView, ShootDayView } from './preparation';
import { SocialAccess } from './social-access';
import { PaymentView } from './payment';
import { sceneSteps, type CustomerScene } from './journey';
import { customerPath, customerParent, customerRoute } from './routes';
import { useFlowNavigation } from '../shell/flow-navigation';
import layout from '../shell/customer-shell.module.css';
import styles from './customer.module.css';

const uploadKeys = new WeakMap<File, Map<string, string>>();
const landingOrigin =
  process.env.NEXT_PUBLIC_LANDING_APP_ORIGIN?.trim().replace(/\/+$/, '') ||
  (process.env.NODE_ENV === 'development' ? 'http://localhost:3000' : 'https://www.manspick.co.kr');

export function CustomerApp({ token }: { token?: string }) {
  const [shoot, setShoot] = useState<ShootDetail>();
  const [overview, setOverview] = useState<BookingOverviewDTO>();
  const [surveyData, setSurveyData] = useState<BookingSurveyDTO & { uploads: AssetDTO[] }>();
  const [shootId, setShootId] = useState('');
  const [verified, setVerified] = useState(false);
  // 예약 없이 로그인한 회원의 이름입니다.
  const [member, setMember] = useState<string>();
  const [last4, setLast4] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [announcement, setAnnouncement] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const dataVersion = useRef(0);
  const overviewVersion = useRef(0);
  const mutations = useRef(0);
  const root = customerPath(token, 'home');
  const { pathname, navigate: navigatePath, back } = useFlowNavigation(root);
  const route = customerRoute(pathname.slice(root.length).split('/').filter(Boolean));
  const scene = route?.scene ?? 'home';
  const isSurvey = scene === 'survey' || scene === 'survey-complete';
  const surveyPage = route?.surveyPage ?? 1;
  const refreshOverview = useCallback(async (id: string) => {
    const version = ++overviewVersion.current;
    const latest = await api<BookingOverviewDTO>(`/bookings/${encodeURIComponent(id)}/overview`);
    if (version !== overviewVersion.current) return;
    setOverview(latest);
  }, []);
  const refresh = useCallback(async (id: string) => {
    const version = ++dataVersion.current;
    const latest = await api<ShootDetail>(`/shoots/${id}`);
    if (version === dataVersion.current) setShoot(latest);
  }, []);

  const refreshSurvey = useCallback(async (id: string) => {
    const version = ++dataVersion.current;
    const survey = await api<BookingSurveyDTO>(`/bookings/${encodeURIComponent(id)}/survey`);
    if (version !== dataVersion.current) return;
    // 사진 목록은 이 예약 버전에서 반영된 업로드를 모두 포함해야 합니다.
    const assets = await api<{ items: AssetDTO[] }>(`/uploads?shootId=${encodeURIComponent(id)}`);
    if (version === dataVersion.current) setSurveyData({ ...survey, uploads: assets.items });
  }, []);

  const loadedRevision = isSurvey ? surveyData?.bookingRevision : shoot?.revision;
  const overviewRevision = overview?.revision;
  useEffect(() => {
    if (
      !verified ||
      !shootId ||
      scene === 'home' ||
      mutations.current ||
      (loadedRevision !== undefined && loadedRevision >= (overviewRevision ?? 0))
    )
      return;
    let active = true;
    (isSurvey ? refreshSurvey : refresh)(shootId).catch((failure: Error) => {
      if (active) setError(failure.message);
    });
    return () => {
      active = false;
    };
  }, [
    verified,
    shootId,
    scene,
    isSurvey,
    surveyData,
    loadedRevision,
    overviewRevision,
    refresh,
    refreshSurvey,
  ]);

  const surveyProgress = overview?.survey;

  useEffect(() => {
    if (
      verified &&
      ((scene === 'survey' && !route?.surveyPage) ||
        (scene === 'survey-complete' && !surveyProgress?.submittedAt))
    ) {
      const resumePage = surveyProgress?.submittedAt
        ? 1
        : ([1, 2, 3, 4].find((page) => !surveyProgress?.pageDone.includes(page)) ?? 4);
      navigatePath(customerPath(token, 'survey', resumePage), true);
    }
  }, [verified, scene, route?.surveyPage, surveyProgress, token, navigatePath]);

  useEffect(() => {
    if (!verified || !shootId || !['home', 'payment', 'shoot-day'].includes(scene) || busy) return;
    let active = true;
    let checking = false;
    const update = async () => {
      if (!active || checking || mutations.current || document.visibilityState === 'hidden') return;
      checking = true;
      try {
        await refreshOverview(shootId);
      } catch {
        // 일시적인 자동 갱신 실패는 현재 화면과 입력을 유지합니다. 직접 확인은 오류를 안내합니다.
      } finally {
        checking = false;
      }
    };
    const timer = setInterval(() => void update(), 15000);
    window.addEventListener('focus', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      active = false;
      overviewVersion.current += 1;
      clearInterval(timer);
      window.removeEventListener('focus', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, [verified, shootId, scene, busy, refreshOverview]);

  async function checkStatus() {
    if (refreshing || mutations.current) return;
    setRefreshing(true);
    setError('');
    try {
      await refreshOverview(shootId);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setRefreshing(false);
    }
  }

  useEffect(() => {
    if (token && sessionStorage.getItem('manspick-social-resume') !== token) return;
    let active = true;
    async function resume() {
      const session = token
        ? await api<{ shootId: string | null }>('/auth/customer/resume', {
            method: 'POST',
            body: JSON.stringify({ token }),
          })
        : await api<SessionDTO>('/session');
      if (!active) return;
      let current = session.shootId;
      // 회원 계정으로만 로그인했다면 그 뒤 결제한 예약이 있는지 확인해 예약 세션으로 바꿉니다.
      if (!current && !token && 'actor' in session && session.actor.customerId) {
        const account = await api<CustomerAccountBookingDTO>('/auth/customer/booking', {
          method: 'POST',
          body: '{}',
        });
        if (!active) return;
        current = account.shootId;
        if (!current) {
          setMember(session.actor.name);
          return;
        }
      }
      if (!current) {
        if (!token) window.location.replace('/user/login');
        return;
      }
      await refreshOverview(current);
      if (!active) return;
      setShootId(current);
      setVerified(true);
      if (token) sessionStorage.removeItem('manspick-social-resume');
    }
    void resume().catch((e: Error) => {
      if (!active) return;
      if (!token && e instanceof ApiError && e.status === 401) {
        window.location.replace('/user/login');
        return;
      }
      setError(e.message);
    });
    return () => {
      active = false;
    };
  }, [token, refreshOverview]);

  async function signIn(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const session = await api<SessionDTO>('/auth/customer', {
        method: 'POST',
        body: JSON.stringify({ token, last4 }),
      });
      const id = session.shootId ?? session.actor.shootId ?? '';
      setShootId(id);
      await refreshOverview(id);
      setVerified(true);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function perform(body: unknown, message = '저장했습니다') {
    dataVersion.current += 1;
    overviewVersion.current++;
    mutations.current += 1;
    setBusy(true);
    setError('');
    try {
      setShoot(await action<ShootDetail>(shootId, body));
      await refreshOverview(shootId).catch(() => {});
      setAnnouncement(message);
      return true;
    } catch (failure) {
      setError((failure as Error).message);
      return false;
    } finally {
      mutations.current -= 1;
      setBusy(false);
    }
  }

  async function saveSurvey(body: Extract<ShootAction, { type: 'save_survey' }>, revision: number) {
    dataVersion.current++;
    overviewVersion.current++;
    mutations.current++;
    setError('');
    try {
      const saved = await api<BookingSurveyDTO>(
        `/bookings/${encodeURIComponent(shootId)}/survey${body.submit ? '/submit' : ''}`,
        {
          method: body.submit ? 'POST' : 'PUT',
          body: JSON.stringify({ answers: body.answers, pageDone: body.pageDone, revision }),
        },
      );
      setSurveyData((current) => {
        if (!current || current.bookingRevision > saved.bookingRevision) return current;
        // 내 저장 외에 다른 변경이 있었다면 남아 있는 사진 목록을 최신 버전으로 간주할 수 없습니다.
        const surveyChange = Number(saved.survey.revision > current.survey.revision);
        const otherChanges = saved.bookingRevision > current.bookingRevision + surveyChange;
        return {
          ...current,
          ...saved,
          bookingRevision: otherChanges ? current.bookingRevision : saved.bookingRevision,
        };
      });
      const { pageDone, submittedAt, dueAt } = saved.survey;
      setOverview((current) =>
        current && current.revision <= saved.bookingRevision
          ? {
              ...current,
              revision: saved.bookingRevision,
              status: saved.status,
              survey: { pageDone, submittedAt, dueAt },
            }
          : current,
      );
      return saved.survey.revision;
    } catch (failure) {
      setError((failure as Error).message);
      return null;
    } finally {
      mutations.current--;
    }
  }

  async function upload(file: File, kind: string) {
    dataVersion.current += 1;
    mutations.current += 1;
    setBusy(true);
    setError('');
    try {
      const form = new FormData();
      form.set('shootId', shootId);
      form.set('kind', kind);
      form.set('file', file);
      const fileKeys = uploadKeys.get(file) ?? new Map<string, string>();
      uploadKeys.set(file, fileKeys);
      const scope = `${shootId}/${kind}`;
      const key = fileKeys.get(scope) ?? crypto.randomUUID();
      fileKeys.set(scope, key);
      const asset = await api<{ id: string }>('/uploads', {
        method: 'POST',
        body: form,
        headers: { 'Idempotency-Key': key },
      });
      fileKeys.delete(scope);
      setAnnouncement('사진을 올렸습니다');
      await reloadUploads('올라갔지만');
      return asset;
    } catch (failure) {
      setError((failure as Error).message);
      return null;
    } finally {
      mutations.current -= 1;
      setBusy(false);
    }
  }

  async function reloadUploads(result: string) {
    await api<{ items: AssetDTO[] }>(`/uploads?shootId=${encodeURIComponent(shootId)}`)
      .then(({ items }) => {
        setShoot((current) => current && { ...current, uploads: items });
        setSurveyData((current) => current && { ...current, uploads: items });
      })
      .catch(() =>
        setError(`사진은 ${result} 목록을 갱신하지 못했습니다. 화면을 다시 열어 확인해주세요.`),
      );
  }

  async function deleteUpload(uploadId: string) {
    dataVersion.current += 1;
    mutations.current += 1;
    setBusy(true);
    setError('');
    try {
      await api(`/uploads/${encodeURIComponent(uploadId)}`, { method: 'DELETE' });
      setAnnouncement('사진을 지웠습니다');
      await reloadUploads('지워졌지만');
      return true;
    } catch (failure) {
      setError((failure as Error).message);
      return false;
    } finally {
      mutations.current -= 1;
      setBusy(false);
    }
  }

  async function logout() {
    setBusy(true);
    setError('');
    try {
      await api('/auth/logout', { method: 'POST' });
      if (!token) {
        window.location.replace('/user/login');
        return;
      }
      dataVersion.current += 1;
      setVerified(false);
      setShoot(undefined);
      setSurveyData(undefined);
      overviewVersion.current++;
      setOverview(undefined);
      setLast4('');
      navigatePath(root, true);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function navigate(next: CustomerScene) {
    const resumePage = surveyProgress?.submittedAt
      ? 1
      : ([1, 2, 3, 4].find((page) => !surveyProgress?.pageDone.includes(page)) ?? 4);
    navigatePath(customerPath(token, next, resumePage));
    setError('');
    setAnnouncement('');
    window.scrollTo({ top: 0 });
  }

  const onHelp = () => window.open(kakaoChannelUrl, '_blank', 'noopener,noreferrer');
  // 촬영을 불러온 분기에서만 아래 화면 props를 사용합니다.
  const viewProps = {
    shoot: shoot!,
    busy,
    onAction: perform,
    onUpload: upload,
    onDeleteUpload: deleteUpload,
    onNavigate: navigate,
    onHelp,
  };
  const surveyView = overview &&
    surveyData && {
      ...overview,
      status: surveyData.status,
      survey: surveyData.survey,
      uploads: surveyData.uploads,
    };

  const waitingForData = !overview || (scene !== 'home' && (isSurvey ? !surveyView : !shoot));

  function retryLoad() {
    setError('');
    const load = !overview ? refreshOverview : isSurvey ? refreshSurvey : refresh;
    void load(shootId).catch((cause) => setError(cause.message));
  }

  if (member !== undefined && !verified && !token)
    return (
      <CustomerShell
        accountAction={
          <button
            type="button"
            className={layout.accountAction}
            aria-label="안전하게 로그아웃"
            title="안전하게 로그아웃"
            disabled={busy}
            onClick={logout}
          >
            <Icon name="logout" size={16} />
          </button>
        }
        footer={<KakaoButton onClick={onHelp} />}
      >
        <section className={layout.stack}>
          <p className={layout.overline}>MY SHOOT</p>
          <EmptyState
            title={member ? `${member}님, 가입을 환영해요` : '가입을 환영해요'}
            description="아직 예약한 촬영이 없어요. 패키지를 고르고 결제할 때 가입한 휴대전화 번호를 입력하면, 이 화면에서 촬영 준비를 이어갈 수 있어요."
            action={<ButtonLink href={landingOrigin + '/'}>촬영 패키지 보러 가기</ButtonLink>}
          />
          {error && <Notice tone="error">{error}</Notice>}
        </section>
      </CustomerShell>
    );

  if (!verified && !token)
    return (
      <CustomerShell>
        {error ? (
          <Notice tone="error">
            {error}
            <Button onClick={() => window.location.reload()}>다시 불러오기</Button>
          </Notice>
        ) : (
          <Loading />
        )}
      </CustomerShell>
    );

  return (
    <CustomerShell
      onBack={
        verified && scene === 'home'
          ? undefined
          : () => back(scene === 'home' ? '/' : customerParent(token, scene, surveyPage))
      }
      onHome={verified ? () => navigate('home') : undefined}
      accountAction={
        verified &&
        scene === 'home' && (
          <button
            type="button"
            className={layout.accountAction}
            aria-label="안전하게 로그아웃"
            title="안전하게 로그아웃"
            disabled={busy}
            onClick={logout}
          >
            <Icon name="logout" size={16} />
          </button>
        )
      }
      step={verified ? sceneSteps[scene] : undefined}
      footer={verified && scene === 'home' ? <KakaoButton onClick={onHelp} /> : undefined}
    >
      {!verified ? (
        <section className={layout.stack}>
          <p className={layout.overline}>MY SHOOT</p>
          <h1>고객님이 맞으신가요?</h1>
          <p>사진과 개인정보를 보호하기 위해 예약하신 휴대전화 뒤 4자리를 확인할게요.</p>
          <form onSubmit={signIn} className={layout.stack}>
            <TextField
              label="휴대전화 뒤 4자리"
              autoFocus
              inputMode="numeric"
              pattern="[0-9]{4}"
              maxLength={4}
              value={last4}
              onValueChange={(value) => setLast4(value.replace(/\D/g, ''))}
              placeholder="0000"
              required
              autoComplete="off"
              className={styles.lastFour}
            />
            {error && <Notice tone="error">{error}</Notice>}
            <Button fullWidth type="submit" loading={busy} disabled={last4.length !== 4}>
              나의 촬영 확인
            </Button>
          </form>
          <p className={layout.small}>5회 연속 실패하면 10분 동안 확인이 제한됩니다.</p>
        </section>
      ) : (
        <>
          {error ? (
            <Notice tone="error">
              {error}
              {waitingForData && <Button onClick={retryLoad}>다시 불러오기</Button>}
            </Notice>
          ) : (
            waitingForData && <Loading />
          )}
          <span className={styles.screenReaderOnly} role="status">
            {announcement}
          </span>
          <div
            className={layout.sceneContent}
            hidden={waitingForData || !['home', 'survey', 'survey-complete'].includes(scene)}
          >
            {scene === 'home' && overview && (
              <>
                <CustomerHome
                  shoot={overview}
                  onNavigate={navigate}
                  onHelp={onHelp}
                  onScheduleSaved={checkStatus}
                />
                {token && <SocialAccess token={token} />}
              </>
            )}
            {surveyView && (
              <Survey
                {...viewProps}
                shoot={surveyView}
                onSaveSurvey={saveSurvey}
                active={scene === 'survey'}
                page={surveyPage}
                onPageChange={(page) => navigatePath(customerPath(token, 'survey', page))}
              />
            )}
            {scene === 'survey-complete' && surveyView?.survey.submittedAt && (
              <SurveyComplete {...viewProps} shoot={surveyView} />
            )}
          </div>
          {scene === 'payment' && shoot && (
            <PaymentView {...viewProps} refreshing={refreshing} onRefresh={checkStatus} />
          )}
          {scene === 'preparation' && shoot && <PreparationView {...viewProps} />}
          {scene === 'plan' && shoot && <PlanView {...viewProps} />}
          {scene === 'shoot-day' && shoot && <ShootDayView {...viewProps} />}
        </>
      )}
    </CustomerShell>
  );
}
