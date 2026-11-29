// 고객 앱의 Vinext 개발 서버와 Workers 빌드를 설정합니다.
import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'vite';
import vinext from 'vinext';

export default defineConfig(({ command, mode }) => {
  if (command === 'build' && mode !== 'production' && mode !== 'test') {
    throw new Error('고객 앱 배포 빌드에는 production 또는 test 모드를 사용해주세요.');
  }
  return {
    define: {
      'process.env.MANSPICK_PRODUCTION_DEMO_LOGIN': JSON.stringify(
        mode === 'production' && process.env.MANSPICK_PRODUCTION_DEMO_LOGIN !== 'false'
          ? 'true'
          : 'false',
      ),
      ...(mode === 'test' && {
        'process.env.MANSPICK_PUBLIC_TEST': JSON.stringify('true'),
        'process.env.NEXT_PUBLIC_LANDING_APP_ORIGIN': JSON.stringify(
          'https://manspick-landing-test.winningant8.workers.dev',
        ),
      }),
    },
    plugins: [
      vinext(),
      cloudflare({
        // 여러 Worker를 동시에 켤 때 OS가 디버거 포트를 각각 배정합니다.
        inspectorPort: 0,
        viteEnvironment: { name: 'rsc', childEnvironments: ['ssr'] },
        // Workers 런타임 타입은 tsconfig에서 @cloudflare/workers-types로 가져옵니다.
        types: { includeRuntime: false },
      }),
    ],
    server: { host: '127.0.0.1', port: 3001, strictPort: true },
  };
});
