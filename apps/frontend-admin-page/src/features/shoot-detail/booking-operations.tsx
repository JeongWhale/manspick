// 운영 중인 캠페인에 고객 예약을 등록합니다.
import { Badge, Button, Panel } from '@manspick/design-system/components';
import { Icon } from '@manspick/design-system/icons';
import type { ShootDetail } from '@manspick/contracts';
import type { PerformAction } from './use-shoot-detail';
import styles from './shoot-detail.module.css';
import operations from './operations.module.css';

type ActionProps = {
  shoot: ShootDetail;
  busy: boolean;
  perform: PerformAction;
};

export function BookingCampaign({ shoot, busy, perform }: ActionProps) {
  if (!shoot.capabilities.includes('enter_campaign') || !shoot.campaigns?.length) return null;
  return (
    <Panel className={styles.summaryPanel}>
      <h3 className={styles.panelTitle}>
        <Icon name="solar/gift-bold" size={18} />
        캠페인 참여
      </h3>
      <ul className={operations.list}>
        {shoot.campaigns.map((c) => (
          <li className={operations.item} key={c.id}>
            <strong>{c.name}</strong>
            {c.entered ? (
              <Badge tone="blue">참여 중</Badge>
            ) : (
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => void perform({ type: 'enter_campaign', campaignId: c.id })}
              >
                참여 등록
              </Button>
            )}
          </li>
        ))}
      </ul>
    </Panel>
  );
}
