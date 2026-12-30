// 직원 계정을 관리하고 권한 변경과 함께 로그인 자격을 회수합니다.
import type { Actor, StaffAccountDTO } from '@manspick/contracts';
import { DomainError, isStaffRole } from '@manspick/domain';
import { auditStatement } from '../activity/audit.ts';
import { batch, first, rows, statement } from '../database/statements.ts';
import type { Env } from '../runtime/env.ts';
import { hashStaffPassword, id } from './crypto.ts';
import { maskPhone, normalizePhone } from './phone.ts';
import { administrator } from './permissions.ts';
import { staffSessionGuard } from './sessions.ts';
import { fixedDemoLogin } from './staff-fixtures.ts';
import { newStaffPassword, staffEmail, staffEmailDomain, staffUsername } from './staff-login.ts';

const columns = 'id,name,email,username,role,active,is_ceo AS isCeo,auth_version AS version,phone';
type AccountRow = Omit<StaffAccountDTO, 'active' | 'isCeo' | 'phoneMasked'> & {
  active: number;
  isCeo: number;
  phone: string | null;
};

function accountDTO({ phone, ...row }: AccountRow): StaffAccountDTO {
  return {
    ...row,
    active: Boolean(row.active),
    isCeo: Boolean(row.isCeo),
    phoneMasked: phone ? maskPhone(phone) : null,
  };
}

// 빈 값은 번호 없음으로 저장합니다. 번호는 국내 휴대전화만 받습니다.
function staffPhone(value: unknown) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || value.length > 20)
    throw new DomainError('INVALID_PHONE', '휴대전화 번호를 확인해주세요.');
  return normalizePhone(value);
}

export async function listStaffAccounts(env: Env, actor: Actor) {
  administrator(actor);
  return (await rows<AccountRow>(env, `SELECT ${columns} FROM staff ORDER BY name,id`)).map(
    (row) => ({
      ...accountDTO(row),
      ...(fixedDemoLogin(env, row.id) && { fixedDemoLogin: true as const }),
    }),
  );
}

export async function registerStaffAccount(
  request: Request,
  env: Env,
  actor: Actor,
  input: {
    name: string;
    email: string;
    role: unknown;
    username: unknown;
    password: unknown;
    phone?: unknown;
  },
) {
  administrator(actor);
  const domain = staffEmailDomain(env);
  const email = staffEmail(input.email, domain);
  if (!email) throw new DomainError('INVALID_INPUT', '허용된 회사 이메일을 입력해주세요.');
  if (!isStaffRole(input.role) || input.role === 'admin')
    throw new DomainError('INVALID_ROLE', '허용되지 않은 역할입니다.');
  const phone = staffPhone(input.phone);
  const account = {
    id: `staff-${id()}`,
    name: input.name,
    email,
    username: staffUsername(input.username),
    isCeo: false,
    role: input.role,
    active: true,
    version: 0,
    phoneMasked: phone && maskPhone(phone),
  };
  return saveAccount(
    request,
    env,
    actor,
    account,
    null,
    'create',
    await hashStaffPassword(newStaffPassword(input.password)),
    phone,
  );
}

// 알림 수신 번호만 바꿉니다. 세션은 auth_version에 묶여 있으므로 버전은 확인만 하고 올리지 않습니다.
// 감사 기록에는 가린 번호만 남깁니다.
export async function changeStaffPhone(
  request: Request,
  env: Env,
  actor: Actor,
  staffId: string,
  input: { version: unknown; phone: unknown },
) {
  administrator(actor);
  const previous = await currentAccount(env, staffId, input.version);
  if (previous.isCeo && actor.id !== staffId)
    throw new DomainError('CEO_ACCOUNT_PROTECTED', '대표 계정은 본인만 관리할 수 있습니다.', 409);
  const phone = staffPhone(input.phone);
  const next = { ...previous, phoneMasked: phone && maskPhone(phone) };
  const guard = id();
  const session = await staffSessionGuard(request, actor.id);
  await batch(env, [
    statement(
      env,
      `INSERT INTO mutation_guards(id,ok) SELECT ?,CASE WHEN
        ${session.condition} AND EXISTS(SELECT 1 FROM staff WHERE id=? AND auth_version=?) THEN 1 ELSE 0 END`,
      guard,
      ...session.values,
      previous.id,
      previous.version,
    ),
    statement(env, 'UPDATE staff SET phone=? WHERE id=?', phone, next.id),
    auditStatement(env, actor, {
      action: 'update_phone',
      targetType: 'staff',
      targetId: next.id,
      previous: { phone: previous.phoneMasked },
      next: { phone: next.phoneMasked },
    }),
    statement(env, 'DELETE FROM mutation_guards WHERE id=?', guard),
  ]);
  return next;
}

async function currentAccount(env: Env, staffId: string, version: unknown) {
  if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 0)
    throw new DomainError('INVALID_INPUT', '계정 버전을 확인해주세요.');
  const row = await first<AccountRow>(env, `SELECT ${columns} FROM staff WHERE id=?`, staffId);
  if (!row) throw new DomainError('NOT_FOUND', '직원 계정을 찾을 수 없습니다.', 404);
  const account = accountDTO(row);
  if (account.version !== version)
    throw new DomainError(
      'CONFLICT',
      '다른 요청이 먼저 변경했습니다. 계정 목록을 새로고침해주세요.',
      409,
    );
  return account;
}

export async function changeStaffAccount(
  request: Request,
  env: Env,
  actor: Actor,
  staffId: string,
  change:
    | { action: 'update'; version: unknown; role: unknown; active: unknown }
    | { action: 'revoke_sessions'; version: unknown },
) {
  administrator(actor);
  const previous = await currentAccount(env, staffId, change.version);
  if (previous.isCeo && actor.id !== staffId)
    throw new DomainError('CEO_ACCOUNT_PROTECTED', '대표 계정은 본인만 관리할 수 있습니다.', 409);
  const next = { ...previous, version: previous.version + 1 };
  if (change.action === 'update') {
    if (!isStaffRole(change.role) || typeof change.active !== 'boolean')
      throw new DomainError('INVALID_INPUT', '역할과 활성 상태를 확인해주세요.');
    if (previous.role === change.role && previous.active === change.active) return previous;
    if (fixedDemoLogin(env, staffId))
      throw new DomainError(
        'FIXED_DEMO_LOGIN',
        '공개 체험 계정의 역할과 활성 상태는 고정되어 있습니다.',
        403,
      );
    // 유일한 대표 계정을 비활성화하거나 강등할 수 없습니다.
    if (actor.id === staffId)
      throw new DomainError(
        'SELF_ACCOUNT_CHANGE',
        '본인 또는 대표 계정의 역할과 활성 상태는 변경할 수 없습니다.',
        409,
      );
    if (change.role === 'admin')
      throw new DomainError('INVALID_ROLE', '직원 또는 디렉터 역할을 선택해주세요.');
    next.role = change.role;
    next.active = change.active;
  }
  return saveAccount(request, env, actor, next, previous, change.action);
}

async function saveAccount(
  request: Request,
  env: Env,
  actor: Actor,
  next: StaffAccountDTO,
  previous: StaffAccountDTO | null,
  action: 'create' | 'update' | 'revoke_sessions',
  passwordHash: string | null = null,
  phone: string | null = null,
) {
  const guard = id();
  const session = await staffSessionGuard(request, actor.id);
  const condition = previous
    ? 'EXISTS(SELECT 1 FROM staff WHERE id=? AND auth_version=?)'
    : 'NOT EXISTS(SELECT 1 FROM staff WHERE email=? COLLATE NOCASE)';
  await batch(env, [
    statement(
      env,
      `INSERT INTO mutation_guards(id,ok) SELECT ?,CASE WHEN
        ${session.condition} AND ${condition} THEN 1 ELSE 0 END`,
      guard,
      ...session.values,
      ...(previous ? [previous.id, previous.version] : [next.email]),
    ),
    ...(previous
      ? [
          statement(
            env,
            'UPDATE staff SET role=?,active=?,auth_version=? WHERE id=?',
            next.role,
            Number(next.active),
            next.version,
            next.id,
          ),
          statement(env, "DELETE FROM sessions WHERE kind='staff' AND staff_id=?", next.id),
          statement(env, 'DELETE FROM staff_login_tokens WHERE staff_id=?', next.id),
        ]
      : [
          statement(
            env,
            'INSERT INTO staff(id,name,email,role,username,password_hash,phone) VALUES(?,?,?,?,?,?,?)',
            next.id,
            next.name,
            next.email,
            next.role,
            next.username,
            passwordHash,
            phone,
          ),
        ]),
    auditStatement(env, actor, {
      action,
      targetType: 'staff',
      targetId: next.id,
      previous: previous && { role: previous.role, active: previous.active },
      next: { role: next.role, active: next.active },
    }),
    statement(env, 'DELETE FROM mutation_guards WHERE id=?', guard),
  ]);
  return next;
}
