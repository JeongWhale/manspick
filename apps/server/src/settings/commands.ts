// 관리자 설정 변경을 검증하고 이전 값과 변경자를 함께 기록합니다.
import {
  datePlusDays,
  DEFAULT_OPERATIONS_POLICY,
  DomainError,
  SLOT_TIMES,
  validateOperationsPolicy,
} from '@manspick/domain';
import type { Actor, OperationsSettingsDTO } from '@manspick/contracts';
import { auditStatement } from '../activity/audit.ts';
import { batch, first, rows, statement } from '../database/statements.ts';
import { requiredText } from '../http/input.ts';
import type { Env } from '../runtime/env.ts';
import { administrator } from '../security/permissions.ts';
import { validatePreparation } from '../shoots/commands/workspace.ts';
import { directorDaysOff, productSettings, settings, workforceSettings } from './queries.ts';
import { catalog } from '../booking/catalog.ts';
import { parseJSON } from '../shared/json.ts';
import {
  integerValue,
  objectValue,
  optionalText,
  replaceSetting,
  safeUrl,
  settingJson,
} from './values.ts';
import { addonRules, catalogRuleStatements, packageRules } from '../booking/catalog-rules.ts';
import { id } from '../security/crypto.ts';
import { releaseExpiredHolds } from '../booking/holds.ts';
import { conflictingReservations } from '../booking/reservations.ts';

export async function updateSettings(env: Env, actor: Actor, body: Record<string, unknown>) {
  await saveSetting(env, actor, body);
  return settings(env, actor);
}

const operationFields = {
  payment_instructions: 'paymentInstructions',
  operations_policy: 'policy',
  preparation_guides: 'preparationGuides',
  neighborhood: 'neighborhoods',
} as const;

export async function saveSettingsSection(
  env: Env,
  actor: Actor,
  section: string,
  body: Record<string, unknown>,
) {
  administrator(actor);
  const type = requiredText(body, 'type', 80);
  if (section === 'operations' && Object.hasOwn(operationFields, type)) {
    return {
      [operationFields[type as keyof typeof operationFields]]: await saveSetting(env, actor, body),
    };
  }
  if (section === 'catalog' && ['package', 'addon', 'package_items'].includes(type)) {
    await saveSetting(env, actor, body);
    return productSettings(env);
  }
  if (section === 'staffing' && ['director_schedule', 'director_skills'].includes(type)) {
    await saveSetting(env, actor, body);
    return workforceSettings(env);
  }
  if (
    (section === 'days-off' && type === 'day_off') ||
    (section === 'campaigns' && type === 'campaign')
  ) {
    await saveSetting(env, actor, body);
    return { saved: true };
  }
  throw new DomainError('UNKNOWN_ACTION', '이 설정에서 지원하지 않는 동작입니다.');
}

async function saveSetting(env: Env, actor: Actor, body: Record<string, unknown>) {
  administrator(actor);
  const type = requiredText(body, 'type', 80);
  const settingKey = type === 'neighborhood' ? 'neighborhoods' : type;
  const storesJson = [
    'payment_instructions',
    'neighborhood',
    'preparation_guides',
    'operations_policy',
  ].includes(type);
  const editsCatalog = type === 'package' || type === 'addon';
  const snapshot =
    storesJson || editsCatalog
      ? await settingJson(env, editsCatalog ? 'catalog_rules' : settingKey)
      : null;
  const statements: D1PreparedStatement[] = [];
  let next: unknown;
  let previous: unknown = null;
  switch (type) {
    case 'director_schedule': {
      const directorId = requiredText(body, 'directorId', 80);
      const person = await first<{ hiredOn: string | null }>(
        env,
        "SELECT hired_on AS hiredOn FROM staff WHERE id=? AND role='director'",
        directorId,
      );
      if (!person || !Array.isArray(body.windows) || body.windows.length > 90)
        throw new DomainError('INVALID_AVAILABILITY', '디렉터와 근무 가능 시간을 확인해주세요.');
      const hiredOn = body.hiredOn === null ? null : requiredText(body, 'hiredOn', 10);
      if (
        hiredOn &&
        (!/^\d{4}-\d{2}-\d{2}$/.test(hiredOn) ||
          !Number.isFinite(Date.parse(hiredOn)) ||
          new Date(hiredOn).toISOString().slice(0, 10) !== hiredOn)
      )
        throw new DomainError('INVALID_DATE', '입사일을 확인해주세요.');
      const windows = body.windows
        .map((value) => {
          const row = objectValue(value);
          const start = Date.parse(requiredText(row, 'startsAt', 40));
          const end = Date.parse(requiredText(row, 'endsAt', 40));
          if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start)
            throw new DomainError(
              'INVALID_AVAILABILITY',
              '근무 가능 구간의 시작과 종료 시각을 확인해주세요.',
            );
          return { startsAt: new Date(start).toISOString(), endsAt: new Date(end).toISOString() };
        })
        .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
      if (windows.some((w, i) => i > 0 && w.startsAt < windows[i - 1]!.endsAt))
        throw new DomainError('INVALID_AVAILABILITY', '겹치는 근무 구간을 합쳐주세요.');
      previous = {
        hiredOn: person.hiredOn,
        windows: await rows(
          env,
          'SELECT director_id AS directorId,starts_at AS startsAt,ends_at AS endsAt FROM director_availability WHERE director_id=? ORDER BY starts_at',
          directorId,
        ),
      };
      next = { directorId, hiredOn, windows };
      statements.push(
        statement(env, 'UPDATE staff SET hired_on=? WHERE id=?', hiredOn, directorId),
        statement(env, 'DELETE FROM director_availability WHERE director_id=?', directorId),
      );
      if (windows.length) {
        statements.push(
          statement(
            env,
            "INSERT INTO director_availability(director_id,starts_at,ends_at) SELECT ?,json_extract(value,'$.startsAt'),json_extract(value,'$.endsAt') FROM json_each(?)",
            directorId,
            JSON.stringify(windows),
          ),
        );
      }
      break;
    }
    case 'package_items': {
      const current = await catalog(env, { includeInactive: true });
      const packageId = requiredText(body, 'packageId', 80);
      if (!current.packages.some((pack) => pack.id === packageId) || !Array.isArray(body.items))
        throw new DomainError('INVALID_PACKAGE', '패키지 구성을 확인해주세요.');
      const seen = new Set<string>();
      const items = body.items.map((row) => {
        const data = objectValue(row);
        const itemId = requiredText(data, 'itemId', 80);
        const inclusionType = data.inclusionType;
        const quantity = integerValue(data.quantity, 100);
        if (
          !quantity ||
          seen.has(itemId) ||
          !current.addons.some((item) => item.id === itemId) ||
          (inclusionType !== 'included' && inclusionType !== 'optional')
        )
          throw new DomainError(
            'INVALID_PACKAGE_ITEM',
            '중복 항목, 구성 방식과 수량을 확인해주세요.',
          );
        seen.add(itemId);
        return { itemId, inclusionType, quantity };
      });
      previous = current.packageItems?.filter((item) => item.packageId === packageId);
      next = { packageId, items };
      statements.push(statement(env, 'DELETE FROM package_items WHERE package_id=?', packageId));
      for (const item of items)
        statements.push(
          statement(
            env,
            'INSERT INTO package_items(package_id,item_id,inclusion_type,quantity) VALUES(?,?,?,?)',
            packageId,
            item.itemId,
            item.inclusionType,
            item.quantity,
          ),
        );
      break;
    }
    case 'operations_policy': {
      next = validateOperationsPolicy(body.value);
      previous = validateOperationsPolicy(parseJSON(snapshot, DEFAULT_OPERATIONS_POLICY));
      break;
    }
    case 'payment_instructions': {
      const data = objectValue(body.value);
      next = {
        bankName: requiredText(data, 'bankName', 100),
        accountNumber: requiredText(data, 'accountNumber', 100),
        accountHolder: requiredText(data, 'accountHolder', 100),
      };
      previous = parseJSON(snapshot, null);
      break;
    }
    case 'neighborhood': {
      const data = objectValue(body.value);
      const value: OperationsSettingsDTO['neighborhoods'][number] = {
        id: requiredText(data, 'id', 80),
        name: requiredText(data, 'name', 100),
        meetingPlace: requiredText(data, 'meetingPlace', 300),
        mapUrl: safeUrl(data.mapUrl),
        parkingNote: optionalText(data.parkingNote),
        parkingUrl: safeUrl(data.parkingUrl),
        hairPlace: optionalText(data.hairPlace, 300),
        hairMapUrl: safeUrl(data.hairMapUrl),
        curriculum: optionalText(data.curriculum),
        active: data.active === true,
      };
      const places = parseJSON<OperationsSettingsDTO['neighborhoods']>(snapshot, []);
      next = [...places.filter((place) => place.id !== value.id), value];
      previous = places;
      statements.push(
        statement(
          env,
          'INSERT INTO neighborhoods(id,name,meeting_point) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,meeting_point=excluded.meeting_point',
          value.id,
          value.name,
          value.meetingPlace,
        ),
      );
      break;
    }
    case 'preparation_guides': {
      const validated = validatePreparation({
        location: { area: '설정 검증', meetingPlace: '설정 검증' },
        guides: body.guides,
      });
      next = validated.guides;
      previous = parseJSON(snapshot, []);
      break;
    }
    case 'day_off': {
      const person = requiredText(body, 'directorId', 100);
      const date = requiredText(body, 'date', 10);
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        Number.isNaN(Date.parse(date)) ||
        new Date(date).toISOString().slice(0, 10) !== date
      )
        throw new DomainError('INVALID_DATE', '휴무 날짜를 확인해주세요.');
      if (
        !(await first(
          env,
          "SELECT id FROM staff WHERE id=? AND role='director' AND active=1",
          person,
        ))
      )
        throw new DomainError('INVALID_ASSIGNEE', '디렉터를 확인해주세요.');
      if (typeof body.unavailable !== 'boolean')
        throw new DomainError('INVALID_INPUT', '휴무 여부를 확인해주세요.');
      if (body.unavailable) {
        const conflicts = conflictingReservations(person, date, [...SLOT_TIMES], {
          startsAt: `${date}T00:00:00+09:00`,
          endsAt: `${datePlusDays(date, 1)}T00:00:00+09:00`,
        });
        await releaseExpiredHolds(env, new Date().toISOString(), conflicts);
        const conflictsQuery = `SELECT s.id FROM shoots s WHERE ${conflicts.sql}`;
        if (await first(env, `${conflictsQuery} LIMIT 1`, ...conflicts.values))
          throw new DomainError('DAY_OCCUPIED', '예약된 촬영을 먼저 재배정해주세요.', 409);
        const guard = id();
        statements.push(
          statement(
            env,
            `INSERT INTO mutation_guards(id,ok) SELECT ?,CASE WHEN NOT EXISTS(${conflictsQuery}) THEN 1 ELSE 0 END`,
            guard,
            ...conflicts.values,
          ),
        );
        statements.push(
          statement(
            env,
            'INSERT INTO director_days_off(director_id,date) VALUES(?,?) ON CONFLICT DO NOTHING',
            person,
            date,
          ),
        );
        statements.push(statement(env, 'DELETE FROM mutation_guards WHERE id=?', guard));
      } else
        statements.push(
          statement(
            env,
            'DELETE FROM director_days_off WHERE director_id=? AND date=?',
            person,
            date,
          ),
        );
      next = { directorId: person, date, unavailable: body.unavailable };
      previous = await directorDaysOff(env);
      break;
    }
    case 'package': {
      const current = await catalog(env, { includeInactive: true });
      const data = objectValue(body.value);
      const packageId = requiredText(data, 'id', 80);
      const existing = current.packages.find((pack) => pack.id === packageId);
      if (!existing) throw new DomainError('INVALID_PACKAGE', '기존 패키지를 선택해주세요.');
      if (data.active !== undefined && typeof data.active !== 'boolean')
        throw new DomainError('INVALID_INPUT', '상품 노출 여부를 확인해주세요.');
      const rules = packageRules(data, existing, current.packages);
      const value = {
        id: packageId,
        ...rules,
        name: requiredText(data, 'name', 100),
        price: integerValue(data.price),
        originalPrice: integerValue(data.originalPrice),
        duration: integerValue(data.duration, 1440),
        outfits: integerValue(data.outfits, 20),
        description: requiredText(data, 'description', 2000),
        active: data.active ?? existing.active,
      };
      if (!value.duration || !value.outfits)
        throw new DomainError('INVALID_INPUT', '시간·의상 수는 1 이상이어야 합니다.');
      statements.push(
        statement(
          env,
          'UPDATE packages SET name=?,price_krw=?,original_price_krw=?,shoot_duration_minutes=?,outfits=?,description=?,is_active=? WHERE id=?',
          value.name,
          value.price,
          value.originalPrice,
          value.duration,
          value.outfits,
          value.description,
          value.active ? 1 : 0,
          value.id,
        ),
      );
      previous = existing;
      statements.push(...catalogRuleStatements(env, 'packages', packageId, rules, snapshot));
      next = value;
      break;
    }
    case 'addon': {
      const current = await catalog(env, { includeInactive: true });
      const data = objectValue(body.value);
      const addonId = requiredText(data, 'id', 80);
      if (data.active !== undefined && typeof data.active !== 'boolean')
        throw new DomainError('INVALID_INPUT', '옵션 노출 여부를 확인해주세요.');
      const oldAddon = current.addons.find((addon) => addon.id === addonId);
      if (
        !oldAddon &&
        (await first(env, 'SELECT id FROM items WHERE id=? AND is_archived=1', addonId))
      )
        throw new DomainError(
          'INVALID_INPUT',
          '보관된 옵션의 아이디입니다. 다른 아이디를 선택해주세요.',
        );
      const rules = addonRules(
        data,
        oldAddon ?? { id: addonId, maxQuantity: integerValue(data.maxQuantity, 20) },
        current.packages,
      );
      const value = {
        id: addonId,
        ...rules,
        name: requiredText(data, 'name', 100),
        price: integerValue(data.price),
        description: requiredText(data, 'description', 2000),
        maxQuantity: integerValue(data.maxQuantity, 20),
        active: data.active ?? oldAddon?.active ?? true,
      };
      if (!value.maxQuantity)
        throw new DomainError('INVALID_INPUT', '최대 수량은 1 이상이어야 합니다.');
      statements.push(
        statement(
          env,
          'INSERT INTO items(id,name,unit_price_krw,description,max_quantity,active) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,unit_price_krw=excluded.unit_price_krw,description=excluded.description,max_quantity=excluded.max_quantity,active=excluded.active',
          value.id,
          value.name,
          value.price,
          value.description,
          value.maxQuantity,
          value.active ? 1 : 0,
        ),
      );
      previous = oldAddon ?? null;
      // 옵션 설정에서 수량 정책을 바꾸면 판매 중인 선택 구성에만 같은 한도를 적용합니다.
      for (const pack of current.packages) {
        const limit = value.packageQuantityLimits[pack.id] ?? value.maxQuantity;
        const oldLimit = oldAddon?.packageQuantityLimits?.[pack.id] ?? oldAddon?.maxQuantity;
        if (limit > 0 && (limit !== oldLimit || value.maxQuantity !== oldAddon?.maxQuantity)) {
          statements.push(
            statement(
              env,
              "UPDATE package_items SET quantity=? WHERE package_id=? AND item_id=? AND inclusion_type='optional'",
              limit,
              pack.id,
              addonId,
            ),
          );
        }
      }
      statements.push(...catalogRuleStatements(env, 'addons', addonId, rules, snapshot));
      next = value;
      break;
    }
    case 'campaign': {
      const data = objectValue(body.value);
      const value = {
        id: requiredText(data, 'id', 80),
        name: requiredText(data, 'name', 200),
        amount: integerValue(data.amount),
        active: data.active === 1 ? 1 : 0,
      };
      statements.push(
        statement(
          env,
          'INSERT INTO campaigns(id,name,amount,active) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,amount=excluded.amount,active=excluded.active',
          value.id,
          value.name,
          value.amount,
          value.active,
        ),
      );
      previous = await first(
        env,
        'SELECT id,name,amount,active FROM campaigns WHERE id=?',
        value.id,
      );
      next = value;
      break;
    }
    case 'director_skills': {
      const current = await catalog(env, { includeInactive: true });
      const directorId = requiredText(body, 'directorId', 100);
      if (
        !(await first(
          env,
          "SELECT 1 FROM staff WHERE id=? AND role='director' AND active=1",
          directorId,
        ))
      )
        throw new DomainError('INVALID_ASSIGNEE', '활성 디렉터를 선택해주세요.');
      if (
        !Array.isArray(body.addonIds) ||
        body.addonIds.some(
          (addonId) =>
            typeof addonId !== 'string' ||
            !current.addons.some((addon) => addon.id === addonId && addon.active),
        ) ||
        new Set(body.addonIds).size !== body.addonIds.length
      )
        throw new DomainError('INVALID_ADDONS', '수행할 수 있는 옵션을 중복 없이 선택해주세요.');
      const addonIds = body.addonIds as string[];
      statements.push(
        statement(
          env,
          'DELETE FROM director_item_skills WHERE director_id=? AND item_id IN (SELECT id FROM items WHERE active=1)',
          directorId,
        ),
      );
      for (const addonId of addonIds)
        statements.push(
          statement(
            env,
            'INSERT INTO director_skills(director_id,addon_id) VALUES(?,?)',
            directorId,
            addonId,
          ),
        );
      const packageIds = body.packageIds;
      if (packageIds !== undefined) {
        if (
          !Array.isArray(packageIds) ||
          new Set(packageIds).size !== packageIds.length ||
          packageIds.some((id) => !current.packages.some((pack) => pack.id === id && pack.active))
        )
          throw new DomainError('INVALID_PACKAGE', '담당 가능한 패키지를 중복 없이 선택해주세요.');
        statements.push(
          statement(
            env,
            'DELETE FROM director_package_skills WHERE director_id=? AND package_id IN (SELECT id FROM packages WHERE is_active=1)',
            directorId,
          ),
          statement(
            env,
            'INSERT INTO director_package_skills(director_id,package_id) SELECT ?,value FROM json_each(?)',
            directorId,
            JSON.stringify(packageIds),
          ),
        );
      }
      previous = {
        addonIds: (
          await rows<{ id: string }>(
            env,
            'SELECT addon_id AS id FROM director_skills WHERE director_id=? ORDER BY addon_id',
            directorId,
          )
        ).map((s) => s.id),
        packageIds: (
          await rows<{ id: string }>(
            env,
            'SELECT package_id AS id FROM director_package_skills WHERE director_id=? ORDER BY package_id',
            directorId,
          )
        ).map((s) => s.id),
      };
      next = { directorId, addonIds, ...(packageIds !== undefined && { packageIds }) };
      break;
    }
    default:
      throw new DomainError('UNKNOWN_ACTION', '지원하지 않는 설정입니다.');
  }
  if (storesJson) statements.push(...replaceSetting(env, settingKey, snapshot, next));
  statements.push(
    auditStatement(env, actor, {
      action: 'update',
      targetType: 'setting',
      targetId: settingKey,
      previous,
      next,
    }),
  );
  await batch(env, statements);
  return next;
}
