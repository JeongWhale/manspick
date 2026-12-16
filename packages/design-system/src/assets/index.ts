// 공용 자산 정보를 외부에 내보내는 공개 경로입니다.
export { assetManifest } from './manifest';
export { default as customerLogo } from './brand/customer-logo.svg?url';
export { default as manspickWordmark } from './brand/manspick-wordmark.svg?url';
export { default as googleSignInLogo } from './brand/google-sign-in.svg?url';
export { brandImages, type BrandImageName } from './brand/brand-images';
export { criticalFontUrls, landingFontUrls } from './fonts/font-urls';
export { sourceImages, sourceImageUrls, type SourceImageName } from './site/source-images';
