// 고객 상세와 디렉터 현장 업무를 역할별로 연결합니다.
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { BOARD_STAGE_LABELS, type StaffRole } from '@manspick/domain';
import { Badge, Button, Loading, Notice } from '@manspick/design-system/components';
import { BoardStageBadge } from '../board/board-stage-badge';
import { CustomerManage, FieldChecklist } from '../director';
import { detailScreen } from '../workspace/model';
import { InternalMemoButton } from './internal-memo';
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
  const boardLabel = shoot?.boardStage
    ? BOARD_STAGE_LABELS[shoot.boardStage - 1]?.split(' (')[0]
    : undefined;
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
            <div className={styles.row}>
              <Heading>{shoot.customerName}</Heading>
              <BoardStageBadge stage={shoot.boardStage ?? null} />
              {shoot.statusLabel &&
                shoot.statusLabel.replace(/\s/g, '') !== boardLabel?.replace(/\s/g, '') && (
                  <Badge tone="blue">{shoot.statusLabel}</Badge>
                )}
            </div>
            <div className={styles.headerActions}>
              <InternalMemoButton key={shoot.id} shoot={shoot} busy={locked} perform={perform} />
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
