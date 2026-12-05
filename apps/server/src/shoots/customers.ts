// 첫 소셜 가입일로 고객을 정렬하고 각 고객의 검색 조건에 맞는 마지막 예약을 연결합니다.
import type {
  Actor,
  CustomerDetailDTO,
  CustomerDirectoryEntryDTO,
  CustomerListPageDTO,
} from '@manspick/contracts';
import { DomainError } from '@manspick/domain';
import { first, rows, type SqlValue } from '../database/statements.ts';
import type { Env } from '../runtime/env.ts';
import { operator } from '../security/permissions.ts';
import { displayContactPhone, maskPhone } from '../security/phone.ts';
import { staffFixtureActor } from '../security/staff-fixtures.ts';
import { parseJSON } from '../shared/json.ts';
import { bookingCustomerId, bookingCustomerName, scheduledStart } from './access.ts';
import { bookingCreatedAt } from './history.ts';

type CustomerRow = {
  id: string;
  name: string;
  phone: string;
  joined_at: string | null;
  shoot_id: string | null;
  package_name: string;
  starts_at: string | null;
};

function directorySource(actor: Actor) {
  if (staffFixtureActor in actor) {
    // 이전 체험 세션은 공개 뷰의 가상 고객만 볼 수 있습니다.
    return {
      customers: `SELECT id||'-customer' AS id,customer_name AS name,phone,NULL AS joined_at,0 AS without_booking
        FROM staff_fixture_board`,
      shoots: `SELECT id,id||'-customer' AS customer_id,customer_name,phone,status,created_at,created_at AS booked_at,
        package_id,json_extract(package_snapshot,'$.name') AS package_name,starts_at
        FROM staff_fixture_board`,
    };
  }
  return {
    customers: `SELECT c.id,c.name,c.phone,a.joined_at,c.id NOT IN (
        SELECT customer_id FROM shoots
        UNION SELECT o.customer_id FROM bookings b JOIN orders o ON o.id=b.order_id WHERE o.customer_id IS NOT NULL
      ) AS without_booking FROM customers c
      LEFT JOIN (
        SELECT customer_id,MIN(strftime('%Y-%m-%dT%H:%M:%fZ',created_at)) AS joined_at
        FROM customer_social_accounts GROUP BY customer_id
      ) a ON a.customer_id=c.id`,
    shoots: `SELECT s.id,${bookingCustomerId} AS customer_id,
        ${bookingCustomerName} AS customer_name,c.phone,s.status,s.created_at,${bookingCreatedAt} AS booked_at,s.package_id,
        COALESCE(o.package_name,CASE WHEN json_valid(s.package_snapshot) THEN json_extract(s.package_snapshot,'$.name') END,s.package_id) AS package_name,
        ${scheduledStart} AS starts_at
      FROM shoots s JOIN customers c ON c.id=s.customer_id
      LEFT JOIN bookings b ON b.id=s.id LEFT JOIN orders o ON o.id=b.order_id`,
  };
}

function customerEntry(row: CustomerRow): CustomerDirectoryEntryDTO {
  return {
    id: row.id,
    name: row.name,
    phoneMasked: maskPhone(row.phone),
    joinedAt: row.joined_at,
    shoot: row.shoot_id
      ? { id: row.shoot_id, packageName: row.package_name, startsAt: row.starts_at }
      : null,
  };
}

export async function getCustomer(
  env: Env,
  actor: Actor,
  customerId: string,
  shootId: string | null,
): Promise<CustomerDetailDTO> {
  operator(actor);
  const source = directorySource(actor);
  const row = await first<CustomerRow>(
    env,
    `SELECT c.id,c.name,c.phone,c.joined_at,s.id AS shoot_id,s.package_name,s.starts_at
     FROM (${source.customers}) c LEFT JOIN (${source.shoots}) s ON s.customer_id=c.id
     WHERE c.id=? AND (c.joined_at IS NOT NULL OR s.id IS NOT NULL OR c.without_booking)
     ${shootId === null ? '' : 'AND s.id=?'}
     ORDER BY s.booked_at DESC,s.id DESC LIMIT 1`,
    customerId,
    ...(shootId === null ? [] : [shootId]),
  );
  if (!row) throw new DomainError('NOT_FOUND', '고객 정보를 찾을 수 없습니다.', 404);
  return { ...customerEntry(row), phone: displayContactPhone(row.phone) };
}

export async function listCustomers(
  env: Env,
  actor: Actor,
  params: URLSearchParams,
): Promise<CustomerListPageDTO> {
  operator(actor);
  const source = directorySource(actor);
  const pageSize = Number(params.get('limit') ?? 20);
  const limit = Number.isInteger(pageSize) ? Math.min(200, Math.max(1, pageSize)) : 20;
  const terms = ['(c.joined_at IS NOT NULL OR s.id IS NOT NULL OR c.without_booking)'];
  const values: SqlValue[] = [];
  const query = params.get('q')?.trim().slice(0, 200);
  if (query) {
    terms.push(`(instr(lower(c.name),lower(?))>0 OR substr(c.phone,-4)=?
      OR instr(lower(s.customer_name),lower(?))>0 OR substr(s.phone,-4)=?)`);
    values.push(query, query, query, query);
  }
  const packageId = params.get('packageId');
  if (packageId) {
    terms.push('s.package_id=?');
    values.push(packageId);
  }
  const shootDate = params.get('shootDate');
  if (shootDate) {
    terms.push("date(s.starts_at,'+09:00')=?");
    values.push(shootDate);
  }
  // 빈 가입일은 모든 가입 회원 다음에 위치합니다. 고객 ID로 동률과 미가입 영역의 순서를 고정합니다.
  const cursor = parseJSON<unknown>(params.get('cursor'), null);
  if (Array.isArray(cursor) && cursor.length === 2 && cursor.every((v) => typeof v === 'string')) {
    terms.push("(COALESCE(c.joined_at,''),c.id)<(?,?)");
    values.push(cursor[0], cursor[1]);
  }
  const matchingCustomers = `FROM contacts c
    LEFT JOIN reservations s ON s.customer_id=c.id AND s.status!='cancelled'
    WHERE ${terms.join(' AND ')}`;
  const customerOrder = "ORDER BY COALESCE(joined_at,'') DESC,id DESC";
  const bookingFilter = Boolean(packageId || shootDate);
  // 고객 검색은 기존 목록 포함 기준으로 한 페이지를 고른 뒤, 각 고객의 취소 건을 포함한 최신 예약을 붙입니다.
  const pageContacts = bookingFilter
    ? ''
    : `page AS (
    SELECT DISTINCT c.id,c.name,c.phone,c.joined_at ${matchingCustomers}
    ORDER BY COALESCE(c.joined_at,'') DESC,c.id DESC LIMIT ?
  ),`;
  const bookingRows = bookingFilter
    ? matchingCustomers
    : 'FROM page c LEFT JOIN reservations s ON s.customer_id=c.id';
  const [result, packages] = await Promise.all([
    rows<CustomerRow>(
      env,
      `WITH contacts AS (${source.customers}), reservations AS (${source.shoots}),
       ${pageContacts} ranked AS (
         SELECT c.id,c.name,c.phone,c.joined_at,s.id AS shoot_id,s.package_name,s.starts_at,
           ROW_NUMBER() OVER (PARTITION BY c.id ORDER BY ${bookingFilter ? 's.created_at' : 's.booked_at'} DESC,s.id DESC) AS position
         ${bookingRows}
       )
       SELECT id,name,phone,joined_at,shoot_id,package_name,starts_at FROM ranked WHERE position=1
       ${customerOrder} ${bookingFilter ? 'LIMIT ?' : ''}`,
      ...values,
      limit + 1,
    ),
    params.get('includePackages') === 'true'
      ? rows<{ id: string; name: string }>(
          env,
          `SELECT package_id AS id,MAX(package_name) AS name FROM (${source.shoots}) s
           WHERE s.status!='cancelled' GROUP BY package_id ORDER BY name,id`,
        )
      : undefined,
  ]);
  const customers = result.slice(0, limit).map(customerEntry);
  const last = customers.at(-1);
  return {
    customers,
    ...(packages && { packages }),
    ...(result.length > limit &&
      last && { nextCursor: JSON.stringify([last.joinedAt ?? '', last.id]) }),
  };
}
