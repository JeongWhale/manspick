// 첫 소셜 가입일로 고객을 정렬하고 각 고객의 검색 조건에 맞는 마지막 예약을 연결합니다.
import type { Actor, CustomerListPageDTO } from '@manspick/contracts';
import { rows, type SqlValue } from '../database/statements.ts';
import type { Env } from '../runtime/env.ts';
import { operator } from '../security/permissions.ts';
import { maskPhone } from '../security/phone.ts';
import { staffFixtureActor } from '../security/staff-fixtures.ts';
import { parseJSON } from '../shared/json.ts';
import { bookingCustomerName, scheduledStart } from './access.ts';

type CustomerRow = {
  id: string;
  name: string;
  phone: string;
  joined_at: string;
  shoot_id: string | null;
  package_name: string;
  starts_at: string | null;
};

const directory = `WITH members AS (
    SELECT c.id,c.name,c.phone,MIN(strftime('%Y-%m-%dT%H:%M:%fZ',a.created_at)) AS joined_at
    FROM customer_social_accounts a JOIN customers c ON c.id=a.customer_id
    GROUP BY c.id
  ), reservations AS (
    SELECT s.id,COALESCE(o.customer_id,s.customer_id) AS customer_id,
      ${bookingCustomerName} AS customer_name,c.phone,s.created_at,s.package_id,
      COALESCE(CASE WHEN json_valid(s.package_snapshot) THEN json_extract(s.package_snapshot,'$.name') END,s.package_id) AS package_name,
      ${scheduledStart} AS starts_at
    FROM shoots s JOIN customers c ON c.id=s.customer_id
    LEFT JOIN bookings b ON b.id=s.id LEFT JOIN orders o ON o.id=b.order_id
    WHERE s.status!='cancelled'
  )`;

export async function listCustomers(
  env: Env,
  actor: Actor,
  params: URLSearchParams,
): Promise<CustomerListPageDTO> {
  operator(actor);
  const includePackages = params.get('includePackages') === 'true';
  // 이전 체험 세션에 공개된 가상 예약에는 소셜 가입 기록이 없습니다.
  if (staffFixtureActor in actor)
    return { customers: [], ...(includePackages && { packages: [] }) };
  const pageSize = Number(params.get('limit') ?? 20);
  const limit = Number.isInteger(pageSize) ? Math.min(200, Math.max(1, pageSize)) : 20;
  const terms: string[] = [];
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
  const cursor = parseJSON<unknown>(params.get('cursor'), null);
  if (Array.isArray(cursor) && cursor.length === 2 && cursor.every((v) => typeof v === 'string')) {
    terms.push('(c.joined_at,c.id)<(?,?)');
    values.push(cursor[0], cursor[1]);
  }
  const [result, packages] = await Promise.all([
    rows<CustomerRow>(
      env,
      `${directory}, ranked AS (
         SELECT c.id,c.name,c.phone,c.joined_at,s.id AS shoot_id,s.package_name,s.starts_at,
           ROW_NUMBER() OVER (PARTITION BY c.id ORDER BY s.created_at DESC,s.id DESC) AS position
         FROM members c LEFT JOIN reservations s ON s.customer_id=c.id
         ${terms.length ? 'WHERE ' + terms.join(' AND ') : ''}
       )
       SELECT id,name,phone,joined_at,shoot_id,package_name,starts_at FROM ranked WHERE position=1
       ORDER BY joined_at DESC,id DESC LIMIT ?`,
      ...values,
      limit + 1,
    ),
    includePackages
      ? rows<{ id: string; name: string }>(
          env,
          `${directory}
           SELECT s.package_id AS id,MAX(s.package_name) AS name
           FROM reservations s JOIN members c ON c.id=s.customer_id
           GROUP BY s.package_id ORDER BY name,id`,
        )
      : undefined,
  ]);
  const customers = result.slice(0, limit).map((row) => ({
    id: row.id,
    name: row.name,
    phoneMasked: maskPhone(row.phone),
    joinedAt: row.joined_at,
    shoot: row.shoot_id
      ? { id: row.shoot_id, packageName: row.package_name, startsAt: row.starts_at }
      : null,
  }));
  const last = customers.at(-1);
  return {
    customers,
    ...(packages && { packages }),
    ...(result.length > limit && last && { nextCursor: JSON.stringify([last.joinedAt, last.id]) }),
  };
}
