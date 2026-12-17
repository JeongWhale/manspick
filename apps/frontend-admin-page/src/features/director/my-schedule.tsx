// 직원의 근무 불가일과 개인 알림, 디렉터에게 배정된 촬영을 한 화면에서 엽니다.
import type { Actor } from '@manspick/contracts';
import { Tabs, type TabItem } from '@manspick/design-system/patterns';
import { MyDaysOff } from '../my-days-off/my-days-off';
import { StaffInbox } from '../operations/staff-inbox';
import type { View } from '../workspace/model';
import { PageHeading } from '../workspace/page-heading';
import { MyCustomers } from './my-customers';

export function MySchedule({
  actor,
  fixture,
  view,
  onNavigate,
}: {
  actor: Actor;
  fixture: boolean;
  view: 'my-schedule' | 'today' | 'my-days-off' | 'inbox';
  onNavigate: (view: View) => void;
}) {
  const active = view === 'today' ? 'my-schedule' : view;
  const shoots = actor.role === 'director' && active === 'my-schedule' && (
    <MyCustomers
      actorId={actor.id}
      today={view === 'today'}
      onNavigate={onNavigate}
      fixture={fixture}
    />
  );
  const tabs: TabItem[] = [];
  if (actor.role === 'director') {
    tabs.push({ value: 'my-schedule', label: '담당 촬영', content: shoots });
  }
  if (!fixture) {
    tabs.push(
      {
        value: 'my-days-off',
        label: '근무 불가일',
        content: active === 'my-days-off' && <MyDaysOff />,
      },
      { value: 'inbox', label: '내 알림', content: active === 'inbox' && <StaffInbox /> },
    );
  }

  // 디렉터 콘솔은 하단 탭 이름(내 고객·스케줄·알림)을 제목으로 씁니다.
  const title =
    actor.role === 'director' && !fixture
      ? { 'my-schedule': '내 고객', 'my-days-off': '스케줄', inbox: '알림' }[active]
      : '내 스케줄';
  return (
    <>
      <PageHeading title={title} />
      {fixture ? (
        shoots
      ) : (
        <Tabs
          label="내 스케줄"
          variant="flush"
          items={tabs}
          value={active}
          onValueChange={(value) => {
            if (value === 'my-schedule' || value === 'my-days-off' || value === 'inbox')
              onNavigate(value);
          }}
        />
      )}
    </>
  );
}
