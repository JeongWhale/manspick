# 맨즈픽 랜딩 앱

서비스 소개, 촬영 패키지 추천, 상담을 제공하는 공개 사이트입니다. 루트에서 `yarn dev`를 실행하고 [localhost:3000](http://localhost:3000)을 엽니다. 화면 문구·사진·연출의 기준은 [원본 사이트 소스](https://github.com/JeongWhale/manspick-site/tree/60d427a5ab7eb0460e1059eaadeecd49bc987c75)입니다.

## 화면과 데이터

| 경로                       | 제공 방식과 담당 코드                                                                                                                                |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                        | 빌드 시 HTML과 RSC를 생성합니다. [landing](src/features/landing/)에 섹션, 갤러리, 상담 폼과 방문 지표 수집이 있습니다.                               |
| `/recommend`               | 요청 시 렌더링합니다. `?pkg=one`, `hybrid`, `allday`를 첫 화면에 반영합니다. [package-quiz](src/features/package-quiz/)에 추천·견적 계산이 있습니다. |
| `/checkout`, `/pay-result` | 선택한 패키지·옵션으로 결제창을 열고 결과를 안내합니다. 기존 `.html` 주소에서도 패키지·옵션과 주문번호를 보존합니다.                                 |
| `/pay-preparing`           | 연결을 준비 중인 결제사와 이용할 수 있는 다른 결제사를 안내합니다. 기존 `/pay-preparing.html?provider=…` 주소도 지원합니다.                          |
| `/terms`, `/privacy`       | 빌드 시 생성하는 약관·개인정보처리방침입니다. 이전 `.html` 주소는 쿼리를 보존해 새 주소로 이동합니다.                                                |
| `/api/*`                   | `@manspick/web/proxy`를 통해 공통 서버에 요청합니다.                                                                                                 |

추천 견적은 [상담용 상품](src/features/package-quiz/marketing-offers.ts)을 사용하고 카카오 상담으로 연결합니다. 추천의 직접 결제 링크는 숨김 상태입니다. 고객 앱의 예약·희망 일정 접수는 별도 흐름입니다. 상담 폼은 동의와 연락처를 확인한 뒤 기존 Google 양식으로 제출합니다. 잔여석·열람자 표시는 시뮬레이션 값입니다.

결제 화면은 기본으로 루시페이먼츠와 코밴 버튼을 표시합니다. 한 곳만 연결됐을 때 준비 중인 버튼을 누르면 이용할 수 있는 결제사를 안내합니다. 두 곳 모두 준비 중이면 선택한 구성을 카카오톡으로 문의할 수 있습니다. 서버에서 주 결제사를 지정하면 버튼 하나를 표시하고, 결제창 발급에 실패하면 연결된 예비 결제사로 시도합니다. [결제 서버 설정](../server/README.md)

코밴에서 승인 서명이 빠진 결과가 돌아오면 ‘결제 확인 중’과 주문번호를 표시합니다. 고객은 같은 주문을 다시 결제할 필요 없이 카카오톡으로 확인을 요청할 수 있습니다.

## 랜딩 행동 통계

홈·맞춤설계·예약 정보 화면은 같은 브라우저의 탭 사이에서 익명 세션을 공유합니다. 마지막 화면 진입·전경 복귀·입력·스크롤 후 30분 이내에 돌아오면 같은 세션입니다. 30분 이상 활동이 없으면 다음 활동부터 새 세션을 시작합니다. 기기는 세션을 시작한 화면 폭이 767px 이하이면 모바일입니다. 홈을 새로고침하거나 다시 열 때마다 랜딩 조회는 1회씩 늘어납니다.

화면 높이 45% 지점에 걸친 섹션의 전경 체류 시간을 누적합니다. 탭을 숨기면 시계를 멈추고 비활성 세션의 체류는 만료 시점까지만 계산합니다. 홈을 떠나면 마지막으로 보던 섹션에서 이탈을 기록합니다. 모바일 OS가 탭을 강제로 종료하면 신호가 누락될 수 있습니다. 클릭은 누를 때마다 세며, 고정 메뉴·하단 상담 버튼은 보던 섹션에, 모달 버튼은 모달을 연 섹션에 귀속합니다. 클릭 이벤트에는 폼 입력값이나 링크 주소 대신 [공용 목록](../../packages/domain/src/landing-analytics.ts)의 고정 식별자를 기록합니다.

맞춤설계는 `/recommend`가 열렸을 때 시작하고, 추천 결과를 실제로 본 시점과 유효한 상품 구성으로 `/checkout`의 예약자 정보 화면을 연 시점을 각각 기록합니다. `/recommend?pkg=…` 상품 바로가기는 설계와 결과가 함께 집계됩니다. 결과와 결제 대체 안내의 카카오톡 버튼은 각각 상담 이동을 기록합니다. 결제 완료는 서버에서 확인한 건만 집계합니다.

## 검색과 캐시

새 랜딩의 공개 주소는 [맨즈픽 랜딩 Worker](https://manspick-landing.manspick.workers.dev)입니다. 대표 도메인의 DNS 전환은 Worker 배포와 별도로 관리합니다.

운영 빌드는 `https://www.manspick.co.kr`를 기본 주소로 사용합니다. 운영 도메인의 홈·약관·개인정보 페이지가 검색과 사이트맵에 포함됩니다. 대표 주소, OG, 구조화 데이터의 기준은 [SEO 설정](src/features/seo/settings.ts)과 [빌드 설정](vite.config.ts)에서 확인할 수 있습니다.

공개 페이지를 수정하면 다시 빌드합니다. 브라우저는 HTML을 재검증하고, Worker는 배포 버전에 해당하는 사전 생성 파일을 사용합니다. 해시가 붙은 정적 자산만 장기 캐시하며 내부 `/_vinext/static-cache/*` 파일은 직접 제공하지 않습니다.

고객사에 공유할 검색 최적화 설명은 [SEO·GEO 개선 보고서(PDF)](../../output/pdf/맨즈픽_SEO_GEO_개선_보고서.pdf)에 있습니다.

## 사진·아이콘·라이선스

- 랜딩 사진은 디자인 시스템의 `sourceImages`에서 가져옵니다. 사진을 교체할 때는 원본 목록과 크기별 WebP를 함께 갱신합니다. [자산 출처와 갱신](../../packages/design-system/README.md#자산-출처와-갱신)
- 공유 이미지는 스마트스토어 상품 사진 상단을 1200×630으로 자른 JPEG입니다. 원본과 [배포 이미지](public/images/og-smartstore-11725751378-wide.jpg)를 함께 보관합니다. [원본 상품](https://smartstore.naver.com/_manspick/products/11725751378)
- 파비콘 원본을 교체하면 `node scripts/generate-site-icons.mjs`로 생성하고 `--check`로 확인합니다. [아이콘 생성 설정과 해시](src/features/seo/icons/manifest.json)
- 레이더 차트는 Chart.js 4.6.1을 자체 호스팅합니다. 배포 파일의 SHA-256은 `87364cc2b2a76a6684929e7d6b80b18a897794db38400caff1fcf1791c6925d2`입니다. [원본 배포 파일](https://cdn.jsdelivr.net/npm/chart.js@4.6.1/dist/chart.umd.min.js) · [MIT 라이선스](public/vendor/chartjs/LICENSE.md)

## 검증

랜딩 앱을 실행한 뒤 저장소 루트에서 브라우저 검사를 실행합니다. 상담 제출은 테스트가 가로챕니다.

```powershell
$env:LANDING_APP_URL = 'http://127.0.0.1:3000'
node --test --test-concurrency=1 tests/landing.browser.test.mjs tests/landing-site.browser.test.mjs tests/landing-media.browser.test.mjs tests/landing-fonts.browser.test.mjs tests/landing-checkout.browser.test.mjs tests/landing-analytics.browser.test.mjs
```

SSG와 검색 헤더는 빌드 프리뷰에서 확인합니다. [정적 페이지 검사](../../tests/landing-static.browser.test.mjs)는 `LANDING_BUILD_ROOT`에 빌드한 앱 디렉터리, `LANDING_APP_URL`에 해당 프리뷰 주소를 지정합니다. 검색 허용 빌드는 `LANDING_INDEXABLE=true`를 사용합니다.
