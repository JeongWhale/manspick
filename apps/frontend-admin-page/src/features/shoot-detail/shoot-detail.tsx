// 고객 상세와 디렉터 현장 업무를 역할별로 연결합니다.
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { BOARD_STAGE_LABELS, type StaffRole } from '@manspick/domain';
import { Button, Loading, Notice, Steps } from '@manspick/design-system/components';
import { Icon } from '@manspick/design-system/icons';
import { CustomerManage, FieldChecklist } from '../director';
import { customerHref, detailScreen } from '../workspace/model';
import { ShootOverview } from './overview';
import { InternalPhotos } from './internal-photos';
import { ShootRequests } from './requests';
import { ShootTimeline } from './timeline';
import { useShootDetail } from './use-shoot-detail';
import styles from './shoot-detail.module.css';
import stageStyles from './stage-progress.module.css';

const boardStageNames = BOARD_STAGE_LABELS.map((label) => label.split(' (')[0]!);

export function ShootDetailScreen({
  shootId,
  role,
  legacyRoute = false,
  heading: Heading = 'h1',
}: {
  shootId: string;
  role: StaffRole;
  legacyRoute?: boolean;
  heading?: 'h1' | 'h2';
}) {
  const { shoot, busy, loading, error, success, perform, reload, refresh } =
    useShootDetail(shootId);
  const [tab, setTab] = useState('overview');
  const screen = detailScreen(useSearchParams().get('screen'), role);
  const router = useRouter();
  const customerId = shoot?.customerId;
  useEffect(() => {
    if (legacyRoute && customerId)
      router.replace(customerHref(customerId, shootId, screen === 'overview' ? undefined : screen));
  }, [legacyRoute, customerId, shootId, screen, router]);
  const [uploading, setUploading] = useState(false);
  const locked = busy || uploading;
  return (
    <div className={styles.stack}>
      {error && <Notice tone="error">{error}</Notice>}
      {success && <Notice tone="success">{success}</Notice>}
      {!shoot ? (
        error ? (
          <Button variant="secondary" loading={loading} onClick={reload}>
            촬영 다시 불러오기
          </Button>
        ) : (
          <Loading />
        )
      ) : screen !== 'overview' ? (
        screen === 'field' ? (
          <FieldChecklist shoot={shoot} busy={locked} perform={perform} />
        ) : (
          <CustomerManage shoot={shoot} busy={locked} perform={perform} />
        )
      ) : (
        <>
          <header className={styles.detailHeading}>
            <Heading>{shoot.customerName}</Heading>
            <div className={styles.headerActions}>
              <a
                className={styles.previewLink}
                href={`/shoots/${encodeURIComponent(shoot.id)}/preview`}
                target="_blank"
                rel="noopener noreferrer"
              >
                고객 화면 미리보기 <span aria-hidden="true">↗</span>
              </a>
            </div>
            <section
              className={stageStyles.progress}
              aria-label="촬영 진행 단계"
              data-pending={(!shoot.boardStage && shoot.status !== 'cancelled') || undefined}
            >
              <p className={stageStyles.summary}>
                <strong>촬영 진행 단계</strong>
                <span>
                  {shoot.boardStage
                    ? `${boardStageNames.length}단계 중 ${shoot.boardStage}단계`
                    : shoot.status === 'cancelled'
                      ? '취소된 예약입니다.'
                      : '1단계 예정 · 결제 완료 후 시작'}
                </span>
              </p>
              <Steps active={shoot.boardStage ?? 0} labels={boardStageNames} />
            </section>
          </header>
          {tab === 'overview' ? (
            <ShootOverview shoot={shoot} busy={locked} perform={perform} onTabChange={setTab} />
          ) : (
            <>
              <nav aria-label="고객 상세 메뉴" className={styles.detailNav}>
                <Button
                  size="sm"
                  variant="secondary"
                  leadingIcon={<Icon name="back" size={16} />}
                  onClick={() => setTab('overview')}
                >
                  고객 상세
                </Button>
                {Object.entries({
                  photos: '예약 내부 사진',
                  requests: '고객 요청',
                  timeline: '변경 기록',
                }).map(([value, label]) => (
                  <Button
                    key={value}
                    size="sm"
                    variant="ghost"
                    aria-current={tab === value ? 'page' : undefined}
                    onClick={() => setTab(value)}
                  >
                    {label}
                  </Button>
                ))}
                <Button size="sm" variant="ghost" loading={loading} onClick={reload}>
                  새로고침
                </Button>
              </nav>
              {tab === 'photos' ? (
                <InternalPhotos
                  shoot={shoot}
                  busy={busy}
                  refresh={refresh}
                  onUploadingChange={setUploading}
                />
              ) : tab === 'requests' ? (
                <ShootRequests shoot={shoot} busy={locked} perform={perform} />
              ) : (
                <ShootTimeline shoot={shoot} />
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
