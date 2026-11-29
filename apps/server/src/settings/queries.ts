// 관리자 권한을 확인한 뒤 직원과 판매 기준 정보를 조회합니다.
import { catalog } from '../booking/catalog.ts';
import type { Actor, OperationsSettingsDTO, SettingsSectionsDTO } from '@manspick/contracts';
import { DomainError } from '@manspick/domain';
import { rows } from '../database/statements.ts';
import type { Env } from '../runtime/env.ts';
import { administrator } from '../security/permissions.ts';
import { settingValue } from './values.ts';
import { operationsPolicy } from './operations-policy.ts';

async function operationalSettings(env: Env): Promise<SettingsSectionsDTO['operations']> {
  return {
    policy: await operationsPolicy(env),
    paymentInstructions: await settingValue<OperationsSettingsDTO['paymentInstructions']>(
      env,
      'payment_instructions',
      null,
    ),
    neighborhoods: await settingValue<OperationsSettingsDTO['neighborhoods']>(
      env,
      'neighborhoods',
      [],
    ),
    preparationGuides: await settingValue<OperationsSettingsDTO['preparationGuides']>(
      env,
      'preparation_guides',
      [],
    ),
  };
}

export function directorDaysOff(env: Env) {
  return rows<OperationsSettingsDTO['daysOff'][number]>(
    env,
    "SELECT d.director_id AS directorId,d.date FROM director_days_off d JOIN staff s ON s.id=d.director_id WHERE s.role='director' ORDER BY d.date",
  );
}

export async function workforceSettings(env: Env) {
  return {
    staff: await rows<OperationsSettingsDTO['staff'][number]>(
      env,
      'SELECT id,name,email,role,active,hired_on AS hiredOn FROM staff ORDER BY id',
    ),
    directorAvailability: await rows<
      NonNullable<OperationsSettingsDTO['directorAvailability']>[number]
    >(
      env,
      'SELECT director_id AS directorId,starts_at AS startsAt,ends_at AS endsAt FROM director_availability ORDER BY director_id,starts_at',
    ),
    directorSkills: await rows<OperationsSettingsDTO['directorSkills'][number]>(
      env,
      'SELECT director_id AS directorId,addon_id AS addonId FROM director_skills ORDER BY director_id,addon_id',
    ),
    directorPackageSkills: await rows<OperationsSettingsDTO['directorPackageSkills'][number]>(
      env,
      'SELECT director_id AS directorId,package_id AS packageId FROM director_package_skills ORDER BY director_id,package_id',
    ),
  };
}

export function campaignRows(env: Env) {
  return rows<OperationsSettingsDTO['campaigns'][number]>(
    env,
    'SELECT id,name,amount,active FROM campaigns ORDER BY id',
  );
}

export async function productSettings(env: Env) {
  const { packages, addons, packageItems } = await catalog(env, { includeInactive: true });
  return { packages, addons, packageItems };
}

export async function readSettingsSection(
  env: Env,
  actor: Actor,
  section: string,
): Promise<SettingsSectionsDTO[keyof SettingsSectionsDTO]> {
  administrator(actor);
  if (section === 'operations') return operationalSettings(env);
  if (section === 'catalog')
    return { ...(await productSettings(env)), ...(await workforceSettings(env)) };
  throw new DomainError('NOT_FOUND', '설정 항목을 찾을 수 없습니다.', 404);
}

export async function settings(env: Env, actor: Actor): Promise<OperationsSettingsDTO> {
  administrator(actor);
  return {
    ...(await operationalSettings(env)),
    ...(await catalog(env, { includeInactive: true })),
    ...(await workforceSettings(env)),
    daysOff: await directorDaysOff(env),
    campaigns: await campaignRows(env),
    mode: 'local',
    externalMessages: false,
  };
}
