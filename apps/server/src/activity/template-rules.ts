// 안내 조건과 실제 고객 정보의 치환을 검사하며 알 수 없는 개인 링크는 만들지 않습니다.
import { BOARD_STAGE_LABELS, DomainError } from '@manspick/domain';
import type { StaffRole } from '@manspick/domain';
import type { Actor, ShootDetail, TemplateRules } from '@manspick/contracts';
import { objectValue, safeUrl } from '../settings/values.ts';

const staffFields = new Set(['예약링크', '다운로드링크', '다운로드비밀번호', '인스타그램']);

export interface TransferAccount {
  bankName: string;
  accountNumber: string;
  accountHolder: string;
}

export function manualChannelOnly(key: string) {
  return key === 'manual-kmong-review' || key === 'manual-partner-intro';
}

export function templateRules(value: unknown): TemplateRules {
  const data = objectValue(value);
  const stages = data.stages;
  const packageIds = data.packageIds;
  const addonIds = data.addonIds;
  const roles = data.roles;
  if (
    !Array.isArray(stages) ||
    stages.some(
      (stage) => !Number.isInteger(stage) || stage < 1 || stage > BOARD_STAGE_LABELS.length,
    ) ||
    !Array.isArray(packageIds) ||
    !Array.isArray(addonIds) ||
    [...packageIds, ...addonIds].some(
      (item) => typeof item !== 'string' || !/^[a-z0-9_-]{1,80}$/.test(item),
    ) ||
    !Array.isArray(roles) ||
    roles.some((role) => !['admin', 'staff', 'director'].includes(role))
  )
    throw new DomainError('INVALID_RULES', '안내의 단계·상품·옵션·발송 담당 조건을 확인해주세요.');
  return {
    stages: [...new Set(stages)],
    packageIds: [...new Set(packageIds)],
    addonIds: [...new Set(addonIds)],
    roles: [...new Set(roles)] as StaffRole[],
  };
}

export function matchesTemplate(
  rules: TemplateRules | undefined,
  shoot: ShootDetail,
  role: Actor['role'],
) {
  if (!rules) return true;
  return (
    (!rules.stages.length || rules.stages.includes(shoot.stage)) &&
    (!rules.packageIds.length || rules.packageIds.includes(shoot.packageId)) &&
    (!rules.addonIds.length || shoot.addons.some((addon) => rules.addonIds.includes(addon.id))) &&
    (!rules.roles.length || rules.roles.some((allowed) => allowed === role))
  );
}

export function prepareTemplate(
  body: string,
  shoot: ShootDetail,
  approved: boolean,
  transferAccount: TransferAccount | null,
  input?: unknown,
) {
  const date = shoot.startsAt ? new Date(shoot.startsAt) : null;
  const values: Record<string, string | undefined> = {
    고객명: shoot.customerName,
    입금은행: transferAccount?.bankName,
    입금계좌: transferAccount?.accountNumber,
    예금주: transferAccount?.accountHolder,
    촬영일: date
      ? new Intl.DateTimeFormat('ko-KR', {
          month: 'numeric',
          day: 'numeric',
          weekday: 'short',
          timeZone: 'Asia/Seoul',
        }).format(date)
      : undefined,
    촬영시간: date
      ? new Intl.DateTimeFormat('ko-KR', {
          hour: 'numeric',
          minute: '2-digit',
          timeZone: 'Asia/Seoul',
        }).format(date)
      : undefined,
    장소: shoot.confirmedSchedule?.location || shoot.preparation?.location.meetingPlace,
    디렉터: shoot.directorName ?? undefined,
    패키지: shoot.packageName,
    의상벌수: String(shoot.package.outfits),
    부가서비스: shoot.addons
      .map((addon) => `${addon.name}${addon.quantity > 1 ? ` ${addon.quantity}개` : ''}`)
      .join(' · '),
  };
  const variables: Record<string, string> = {};
  const missing = new Set<string>();
  const manualVariables = [
    ...new Set(
      Array.from(body.matchAll(/#?\{([^{}\r\n]+)\}/g), ([, name]) => name!).filter((name) =>
        staffFields.has(name),
      ),
    ),
  ];
  for (const [name, value] of Object.entries(input === undefined ? {} : objectValue(input))) {
    if (
      !manualVariables.includes(name) ||
      typeof value !== 'string' ||
      /[\r\n]/.test(value) ||
      value.length > (name.includes('링크') ? 2000 : 200)
    )
      throw new DomainError(
        'INVALID_VARIABLES',
        '이 안내에서 입력할 수 있는 고객별 값과 형식을 확인해주세요.',
      );
    const text = value.trim();
    if (text && (name.includes('링크') || (name === '인스타그램' && text.includes('://'))))
      safeUrl(text);
    values[name] = text;
  }
  const source =
    approved || values.부가서비스
      ? body
      : body
          .split('\n')
          .filter((line) => !line.includes('{부가서비스}'))
          .join('\n');

  function substitute(match: string, name: string) {
    const value = Object.hasOwn(values, name) && values[name];
    if (!value) {
      missing.add(name);
      return match;
    }
    variables['#{' + name + '}'] = value;
    return value;
  }

  const fields = /#?\{([^{}\r\n]+)\}/g;
  const renderedBody = source.replace(fields, substitute);
  const historyBody = source.replace(fields, (match, name: string) =>
    staffFields.has(name) ? '[' + name + ' 비공개]' : substitute(match, name),
  );
  return { renderedBody, historyBody, variables, manualVariables, missing: [...missing] };
}
