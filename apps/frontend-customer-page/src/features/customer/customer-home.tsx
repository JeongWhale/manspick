// 고객이 신청한 희망 일정과 디렉터가 확정한 촬영 안내, 다음 할 일을 보여줍니다.
import type { BookingOverviewDTO } from '@manspick/contracts';
import { Button, Panel, Steps } from '@manspick/design-system/components';
import { Icon } from '@manspick/design-system/icons';
import { SectionHeader } from '@manspick/design-system/patterns';
import { customerStages, resolveJourney, type CustomerScene } from './journey';
import { packageSummary, prepaidPlatform, shootDate, shootSchedule } from './presentation';
import { ReplaceTimeOptions } from './replace-time-options';
import styles from './customer.module.css';

export function CustomerHome({
  shoot,
  onNavigate,
  onHelp,
  onScheduleSaved,
}: {
  shoot: BookingOverviewDTO;
  onNavigate: (scene: CustomerScene) => void;
  onHelp: () => void;
  onScheduleSaved?: () => Promise<void>;
}) {
  const { state, scene, stage } = resolveJourney(shoot);
  const labels = {
    options: '촬영 옵션 문의하기',
    payment: '결제 안내 보기',
    survey: shoot.survey?.pageDone.length ? '내 정보 이어서 작성하기' : '내 정보 작성하기',
    preparation: '촬영 준비 안내 보기',
    'shoot-day': '촬영 진행 확인',
    results: '결과물 수령',
    complete: '결과물 전달 완료',
    cancelled: '촬영 취소',
  };
  const payment = shoot.payments.find((entry) => entry.kind === 'base');
  const platform = prepaidPlatform(payment?.channel);
  const testOrder = payment?.channel === 'pg';
  const action =
    state === 'payment'
      ? platform || testOrder
        ? '확인 상태 보기'
        : '입금 안내 보기'
      : labels[state];
  const options = shoot.timeOptions ?? [];
  const confirmation = shoot.confirmedSchedule;
  const selected = options.find((option) => option.id === confirmation?.optionId);
  const days = [...new Set(options.map((option) => option.date))];
  const meetingPlace = confirmation?.location || shoot.preparation?.location.meetingPlace;
  const links = (
    [
      {
        scene: 'payment',
        label: '결제 내역',
        icon: 'solar/wallet-bold',
        visible: state !== 'cancelled',
      },
      {
        scene: 'survey-complete',
        label: '제출한 설문',
        icon: 'solar/document-text-bold',
        visible: shoot.survey?.submittedAt,
      },
      {
        scene: 'plan',
        label: '촬영 설계',
        icon: 'solar/camera-bold',
        visible: shoot.plan?.sharedAt,
      },
    ] as const
  ).filter((link) => link.visible);
  const scheduledStart = selected
    ? `${selected.date}T${selected.time}+09:00`
    : confirmation || !options.length
      ? shoot.startsAt
      : null;
  const cancelled = state === 'cancelled';
  return (
    <div className={styles.home}>
      <SectionHeader title={`${shoot.customerName}님의 촬영`} />
      <section className={styles.nextAction}>
        <h2>{state === 'cancelled' || state === 'complete' ? action : '촬영 진행 상황'}</h2>
        {state !== 'cancelled' && (
          <Steps
            active={state === 'complete' ? customerStages.length + 1 : stage}
            labels={customerStages}
          />
        )}
        {state === 'results' && <p>촬영을 마쳤어요. 사진은 네이버 클라우드로 전달해요.</p>}
        {state === 'survey' && (
          <p>
            {shoot.survey?.dueAt && `${shootDate(shoot.survey.dueAt)}까지 `}촬영에 필요한 내 정보를
            작성해주세요. 담당 디렉터가 답변을 보고 코디와 촬영 장소를 준비해요.
          </p>
        )}
        {state === 'payment' && (
          <p>
            {platform
              ? `${platform}에서 결제하신 내역을 확인하고 있어요.`
              : testOrder
                ? '이전에 접수한 주문의 결제 내역을 확인하고 있어요.'
                : shoot.paymentInstructions
                  ? `${shoot.paymentInstructions.bankName} ${shoot.paymentInstructions.accountNumber} · ${shoot.totalAmount.toLocaleString('ko-KR')}원`
                  : '결제 확인 내역을 확인해주세요.'}
          </p>
        )}
        {scene && (
          <Button fullWidth onClick={() => (scene === 'home' ? onHelp() : onNavigate(scene))}>
            {action}
          </Button>
        )}
        {state === 'cancelled' && (
          <Button variant="secondary" onClick={onHelp}>
            예약 문의하기
          </Button>
        )}
      </section>
      <Panel className={styles.homeCard}>
        <h2>촬영 일정</h2>
        <ul className={styles.scheduleFacts}>
          <li>
            <Icon name="calendar" size={18} label="촬영 일시" />
            {cancelled ? (
              '취소된 촬영이에요.'
            ) : scheduledStart ? (
              <time dateTime={scheduledStart}>{shootSchedule(shoot, scheduledStart)}</time>
            ) : (
              '담당 디렉터 확인 중'
            )}
          </li>
          <li>
            <Icon name="solar/map-point-bold" size={18} label="촬영 장소" />
            {meetingPlace || (cancelled ? '장소 미정' : '촬영 장소는 정해지면 바로 안내드려요.')}
          </li>
          <li>
            <Icon name="solar/user-bold" size={18} />
            담당 디렉터 {shoot.directorName || (cancelled ? '미배정' : '배정 중')}
          </li>
          <li>
            <Icon name="solar/tag-price-bold" size={18} label="신청 구성" />
            {packageSummary(shoot)}
          </li>
        </ul>
        {!cancelled && options.length > 0 && !confirmation && (
          <div className={styles.requestedSchedule}>
            <h3>제출한 희망 일정</h3>
            <ul className={styles.scheduleDays}>
              {days.map((date) => (
                <li key={date}>
                  <time dateTime={date}>{shootDate(date)}</time>
                  <div className={styles.scheduleTimes}>
                    {options
                      .filter((option) => option.date === date)
                      .map((option) => (
                        <time key={option.id} dateTime={`${date}T${option.time}+09:00`}>
                          {option.time}
                        </time>
                      ))}
                  </div>
                </li>
              ))}
            </ul>
            {onScheduleSaved && options.every((option) => option.available === false) && (
              <ReplaceTimeOptions
                key={options.map((option) => option.id).join(',')}
                shootId={shoot.id}
                previousOptionIds={options.map((option) => option.id)}
                onSaved={onScheduleSaved}
              />
            )}
          </div>
        )}
      </Panel>
      {Boolean(shoot.notices?.length) && (
        <Panel className={styles.homeCard}>
          <h2>
            <Icon name="solar/document-text-bold" size={18} />
            촬영 안내
          </h2>
          <ul className={styles.noticeList}>
            {shoot.notices!.map((notice) => (
              <li key={notice.id}>
                <p>{notice.body}</p>
                <time dateTime={notice.createdAt}>
                  {new Date(notice.createdAt).toLocaleDateString('ko-KR', {
                    timeZone: 'Asia/Seoul',
                  })}
                </time>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {links.length > 0 && (
        <nav aria-label="나의 촬영 여정" className={styles.journeyLinks}>
          {links.map((link) => (
            <Button
              key={link.scene}
              variant="ghost"
              size="md"
              leadingIcon={<Icon name={link.icon} size={18} />}
              trailingIcon={<Icon name="customer/chevron" size={16} />}
              onClick={() => onNavigate(link.scene)}
            >
              {link.label}
            </Button>
          ))}
        </nav>
      )}
    </div>
  );
}
