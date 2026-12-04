// 공개 직원 세션의 업무 SQL과 사진 요청을 같은 운영 저장소 안의 체험 영역으로 보냅니다.
import type { Env } from '../runtime/env.ts';

const prefix = 'staff_demo_';
const identifier = /^[a-z_][a-z0-9_]*$/i;
const clauseEnd = new Set([
  'where',
  'group',
  'having',
  'window',
  'order',
  'limit',
  'union',
  'intersect',
  'except',
  'returning',
]);
const afterRelation = new Set([
  ...clauseEnd,
  'on',
  'using',
  'inner',
  'left',
  'right',
  'full',
  'outer',
  'cross',
  'natural',
  'join',
  'select',
  'values',
  'default',
  'set',
  'with',
]);

// SQL은 서버 코드에서만 오고 사용자 값은 D1에 별도로 바인딩됩니다.
// 읽기와 쓰기의 모든 테이블에 접두사를 붙입니다. 새 테이블에 체험 사본이 없으면 조회가 실패합니다.
export function staffDemoSql(sql: string): string {
  const tokens = [
    ...sql.matchAll(
      /'(?:''|[^'])*'|"(?:""|[^"])*"|`[^`]*`|\[[^\]]*\]|--[^\n]*|\/\*[\s\S]*?\*\/|[a-z_][a-z0-9_$]*|\S/gi,
    ),
  ].filter(([token]) => !token.startsWith('--') && !token.startsWith('/*'));
  const words = tokens.map(([token]) => token.toLowerCase());
  const edits = new Map<number, string>();

  const unsupported = () => new Error('체험 영역에서 지원하지 않는 업무 SQL입니다.');

  if (!['select', 'insert', 'update', 'delete', 'with'].includes(words[0] ?? ''))
    throw unsupported();
  const fromAtDepth = new Set<number>();
  let depth = 0;

  function relation(index: number, read: boolean) {
    const name = words[index] ?? '';
    const next = words[index + 1];
    if (read && name === '(' && (next === 'select' || next === 'with')) return;
    if (read && name === 'json_each' && next === '(') return;
    if (!identifier.test(name) || next === '.' || (read && next === '(')) throw unsupported();
    const alias = next === 'as' || (next && identifier.test(next) && !afterRelation.has(next));
    const original = tokens[index]![0];
    edits.set(index, prefix + original + (alias ? '' : ' AS ' + original));
  }

  for (let i = 0; i < words.length; i++) {
    const word = words[i]!;
    if (word === ';' && i !== words.length - 1) throw unsupported();
    // SQLite의 축약 IN table 형식과 스키마 제어문은 업무 쿼리에 사용하지 않습니다.
    if (word === 'in' && words[i + 1] !== '(') throw unsupported();
    if (word === '(') depth++;
    if (word === ')') {
      fromAtDepth.delete(depth);
      depth--;
    }
    if (clauseEnd.has(word) || (word === 'on' && words[i + 1] === 'conflict'))
      fromAtDepth.delete(depth);
    if (word === 'from' || word === 'join') {
      fromAtDepth.add(depth);
      relation(i + 1, true);
    } else if (word === ',' && fromAtDepth.has(depth)) {
      relation(i + 1, true);
    } else if (word === 'into' || (word === 'update' && words[i - 1] !== 'do')) {
      relation(i + 1, false);
    }
    // WITH 절에서 선언한 임시 결과도 같은 이름 규칙으로 참조합니다.
    if (word === 'with' || word === ',') {
      const name = i + 1;
      if (!identifier.test(words[name] ?? '')) continue;
      let j = name + 1;
      if (words[j] === '(') {
        j++;
        while (identifier.test(words[j] ?? '') || words[j] === ',') j++;
        if (words[j++] !== ')') continue;
      }
      if (words[j] !== 'as') continue;
      j++;
      if (words[j] === 'materialized') j++;
      if (words[j] === '(') edits.set(name, prefix + tokens[name]![0]);
    }
  }
  let result = '';
  let end = 0;
  for (let i = 0; i < tokens.length; i++) {
    const replacement = edits.get(i);
    if (!replacement) continue;
    const token = tokens[i]!;
    result += sql.slice(end, token.index) + replacement;
    end = token.index + token[0].length;
  }
  return result + sql.slice(end);
}

export async function staffDemoReady(env: Env) {
  const marker = await env.DB.prepare(
    "SELECT 1 AS ok FROM sqlite_schema WHERE type='table' AND name='staff_demo_workspace'",
  ).first();
  return (
    !!marker && !!(await env.DB.prepare('SELECT 1 FROM staff_demo_workspace WHERE id=1').first())
  );
}

export function staffDemoStorage(env: Env): Pick<Env, 'DB' | 'BUCKET'> {
  return {
    DB: {
      prepare: (sql) => env.DB.prepare(staffDemoSql(sql)),

      batch: (statements) => env.DB.batch(statements),
    },
    BUCKET: {
      async get(key) {
        const chunk = (part: number) =>
          env.DB.prepare('SELECT bytes FROM staff_demo_file_chunks WHERE object_key=? AND part=?')
            .bind(key, part)
            .first<{ bytes: number[] | ArrayBuffer }>();

        const first = await chunk(0);
        if (!first) return null;
        let part = 0;
        return {
          body: new ReadableStream<Uint8Array>({
            async pull(controller) {
              const row = part === 0 ? first : await chunk(part);
              if (row) {
                controller.enqueue(new Uint8Array(row.bytes));
                part++;
              } else controller.close();
            },
          }),
        };
      },

      async put(key, body) {
        // 업무 코드가 파일마다 새 키를 발급합니다. D1의 행 크기 제한 아래로 나눠 원자적으로 저장합니다.
        const chunkSize = 512 * 1024;
        const chunks: D1PreparedStatement[] = [];
        for (let offset = 0; offset < body.byteLength; offset += chunkSize) {
          chunks.push(
            env.DB.prepare(
              'INSERT INTO staff_demo_file_chunks(object_key,part,bytes) VALUES(?,?,?)',
            ).bind(
              key,
              chunks.length,
              new Uint8Array(body, offset, Math.min(chunkSize, body.byteLength - offset)),
            ),
          );
        }
        if (chunks.length) await env.DB.batch(chunks);
      },

      async delete(key) {
        await env.DB.prepare('DELETE FROM staff_demo_file_chunks WHERE object_key=?')
          .bind(key)
          .run();
      },
    },
  };
}
