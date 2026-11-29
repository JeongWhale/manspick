// 고객 앱 Worker의 정적 파일과 API 서비스 연결을 설정합니다.
import { bindings, defineConfig, defineWorker } from 'cf/config';

export default defineConfig({
  worker: defineWorker(({ mode, isPreview }) => {
    const environment = process.env.CLOUDFLARE_ENV;
    if (
      isPreview ||
      (mode !== 'production' && mode !== 'development' && mode !== 'test') ||
      (environment && environment !== mode)
    ) {
      throw new Error('고객 앱은 로컬 개발, 공개 테스트, 운영 모드를 지원합니다.');
    }
    const production = mode === 'production';
    const publicTest = mode === 'test';
    return {
      name: publicTest
        ? 'manspick-customer-test'
        : production
          ? 'manspick-user'
          : 'manspick-user-local',
      workersDev: production || publicTest,
      ...(publicTest && { observability: { enabled: false } }),
      previewUrls: false,
      entrypoint: 'vinext/server/fetch-handler',
      compatibilityDate: '2026-11-06',
      compatibilityFlags: ['nodejs_compat'],
      assets: {
        htmlHandling: 'none',
        notFoundHandling: 'none',
        runWorkerFirst: ['/*', '!/_next/static/*', '!/*/_next/static/*'],
      },
      env: {
        ASSETS: bindings.assets(),
        MANSPICK_API: bindings.worker({
          worker: publicTest
            ? 'manspick-public-api-test'
            : production
              ? 'manspick-api'
              : 'manspick-api-local',
        }),
      },
    };
  }),
});
