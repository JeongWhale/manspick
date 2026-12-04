// 고객 상세와 디렉터 현장 업무를 역할별로 연결합니다.
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { koreaDate, type StaffRole } from '@manspick/domain';
import { Badge, Button, Loading, Notice } from '@manspick/design-system/components';
import { BoardStageBadge } from '../board/board-stage-badge';
import { BookingHistory } from './booking-history';
import { CustomerManage, FieldChecklist } from '../director';
import { detailScreen } from '../workspace/model';
import { AssignmentDialog } from './assignment-dialog';
import { ShootOverview } from './overview';
import { InternalPhotos } from './internal-photos';
import { ShootRequests } from './requests';
import { ShootSurvey } from './survey';
import { ShootTimeline } from './timeline';
import { useShootDetail } from './use-shoot-detail';
import styles from './shoot-detail.module.css';

export function ShootDetailScreen({
  shootId,
  role,
  heading: Heading = 'h1',
}: {
  shootId: string;
  role: StaffRole;
  heading?: 'h1' | 'h2';
}) {
  const { shoot, busy, loading, error, success, perform, reload, refresh } =
    useShootDetail(shootId);
  const [tab, setTab] = useState('overview');
  const screen = detailScreen(useSearchParams().get('screen'), role);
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
            <div className={styles.stackSmall}>
              <div className={styles.row}>
                <Heading>{shoot.customerName}</Heading>
                <BoardStageBadge stage={shoot.boardStage ?? null} />
                <Badge tone="blue">{shoot.statusLabel}</Badge>
              </div>
              <p className={styles.detailSubtitle}>
                {shoot.packageName} ·{' '}
                {shoot.startsAt
                  ? '촬영일 ' + koreaDate(new Date(shoot.startsAt))
                  : '촬영 일정 미정'}
              </p>
            </div>
            <div className={styles.headerActions}>
              <AssignmentDialog shoot={shoot} busy={locked} perform={perform} />
              <a
                className={styles.previewLink}
                href={`/shoots/${encodeURIComponent(shoot.id)}/preview`}
                target="_blank"
                rel="noopener noreferrer"
              >
                고객 화면 미리보기 <span aria-hidden="true">↗</span>
              </a>
            </div>
          </header>
          <BookingHistory key={shoot.id} shootId={shoot.id} />
          {tab === 'overview' ? (
            <ShootOverview shoot={shoot} busy={locked} perform={perform} onTabChange={setTab} />
          ) : (
            <>
              <div className={styles.row}>
                <Button size="sm" variant="secondary" onClick={() => setTab('overview')}>
                  ← 고객 상세
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setTab('survey')}>
                  설문
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setTab('photos')}>
                  예약 내부 사진
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setTab('requests')}>
                  요청
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setTab('timeline')}>
                  타임라인
                </Button>
                <Button size="sm" variant="ghost" loading={loading} onClick={reload}>
                  새로고침
                </Button>
              </div>
              {tab === 'survey' ? (
                <ShootSurvey shoot={shoot} />
              ) : tab === 'photos' ? (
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
