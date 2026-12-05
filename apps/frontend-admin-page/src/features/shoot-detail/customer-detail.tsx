// 고객 주소에서 선택한 예약이나 최신 예약을 열고, 예약이 없는 고객의 기본 정보도 표시합니다.
import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import type { CustomerDirectoryEntryDTO } from '@manspick/contracts';
import { Button, Loading, Notice, Panel } from '@manspick/design-system/components';
import type { StaffRole } from '@manspick/domain';
import { api } from '@manspick/web/client';
import { ShootDetailScreen } from './shoot-detail';

type Props = { customerId: string; role: StaffRole };

export function CustomerDetail({ customerId, role }: Props) {
  const shootId = useSearchParams().get('shoot');
  const query = shootId === null ? '' : '?' + new URLSearchParams({ shoot: shootId });
  const path = `/customers/${encodeURIComponent(customerId)}${query}`;
  return <CustomerBooking key={path} path={path} role={role} />;
}

function CustomerBooking({ path, role }: { path: string; role: StaffRole }) {
  const [customer, setCustomer] = useState<CustomerDirectoryEntryDTO>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    api<CustomerDirectoryEntryDTO>(path, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setCustomer(result);
      })
      .catch((cause: Error) => {
        if (!controller.signal.aborted) setError(cause.message);
      });
    return () => controller.abort();
  }, [path, attempt]);

  if (error)
    return (
      <Panel>
        <Notice tone="error">{error}</Notice>
        <Button
          variant="secondary"
          onClick={() => {
            setError('');
            setAttempt((value) => value + 1);
          }}
        >
          다시 불러오기
        </Button>
      </Panel>
    );
  if (!customer) return <Loading />;
  if (customer.shoot) return <ShootDetailScreen shootId={customer.shoot.id} role={role} />;
  return (
    <Panel>
      <h1>{customer.name}</h1>
      <p>{customer.phoneMasked}</p>
      <p>예약 내역 없음</p>
    </Panel>
  );
}
