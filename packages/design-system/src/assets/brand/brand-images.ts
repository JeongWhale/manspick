// 피그마 브랜드 사진을 이름으로 찾아 쓸 수 있게 공개합니다.
import groomingGuide from './grooming-guide.webp?url';
import heroAfter1 from './hero-after-1.webp?url';
import heroAfter2 from './hero-after-2.webp?url';
import heroAfter3 from './hero-after-3.webp?url';
import heroAfter4 from './hero-after-4.webp?url';
import heroAfter5 from './hero-after-5.webp?url';
import heroAfter6 from './hero-after-6.webp?url';
import heroBefore1 from './hero-before-1.webp?url';
import heroBefore2 from './hero-before-2.webp?url';
import heroBefore3 from './hero-before-3.webp?url';
import heroBefore4 from './hero-before-4.webp?url';
import heroBefore5 from './hero-before-5.webp?url';
import heroBefore6 from './hero-before-6.webp?url';
import location1 from './location-1.webp?url';
import location2 from './location-2.webp?url';
import location3 from './location-3.webp?url';
import peace from './peace.webp?url';
import props1 from './props-1.webp?url';
import props2 from './props-2.webp?url';
import props3 from './props-3.webp?url';
import props4 from './props-4.webp?url';
import props5 from './props-5.webp?url';
import props6 from './props-6.webp?url';
import props7 from './props-7.webp?url';
import props8 from './props-8.webp?url';
import styling1 from './styling-1.webp?url';
import styling10 from './styling-10.webp?url';
import styling11 from './styling-11.webp?url';
import styling12 from './styling-12.webp?url';
import styling2 from './styling-2.webp?url';
import styling3 from './styling-3.webp?url';
import styling4 from './styling-4.webp?url';
import styling5 from './styling-5.webp?url';
import styling6 from './styling-6.webp?url';
import styling7 from './styling-7.webp?url';
import styling8 from './styling-8.webp?url';
import styling9 from './styling-9.webp?url';
import teamInfluencer3 from './team-influencer-3.webp?url';
import teamInfluencer5 from './team-influencer-5.webp?url';

export const brandImages = {
  'grooming-guide': {
    src: groomingGuide,
    width: 540,
    height: 720,
  },
  'hero-after-1': {
    src: heroAfter1,
    width: 540,
    height: 720,
  },
  'hero-after-2': {
    src: heroAfter2,
    width: 540,
    height: 720,
  },
  'hero-after-3': {
    src: heroAfter3,
    width: 540,
    height: 720,
  },
  'hero-after-4': {
    src: heroAfter4,
    width: 540,
    height: 720,
  },
  'hero-after-5': {
    src: heroAfter5,
    width: 540,
    height: 720,
  },
  'hero-after-6': {
    src: heroAfter6,
    width: 540,
    height: 720,
  },
  'hero-before-1': {
    src: heroBefore1,
    width: 540,
    height: 720,
  },
  'hero-before-2': {
    src: heroBefore2,
    width: 540,
    height: 720,
  },
  'hero-before-3': {
    src: heroBefore3,
    width: 540,
    height: 720,
  },
  'hero-before-4': {
    src: heroBefore4,
    width: 540,
    height: 720,
  },
  'hero-before-5': {
    src: heroBefore5,
    width: 540,
    height: 720,
  },
  'hero-before-6': {
    src: heroBefore6,
    width: 540,
    height: 720,
  },
  'location-1': {
    src: location1,
    width: 540,
    height: 720,
  },
  'location-2': {
    src: location2,
    width: 540,
    height: 720,
  },
  'location-3': {
    src: location3,
    width: 540,
    height: 720,
  },
  peace: { src: peace, width: 540, height: 720 },
  'props-1': { src: props1, width: 540, height: 720 },
  'props-2': { src: props2, width: 540, height: 720 },
  'props-3': { src: props3, width: 540, height: 720 },
  'props-4': { src: props4, width: 540, height: 720 },
  'props-5': { src: props5, width: 540, height: 720 },
  'props-6': { src: props6, width: 540, height: 720 },
  'props-7': { src: props7, width: 540, height: 720 },
  'props-8': { src: props8, width: 540, height: 720 },
  'styling-1': { src: styling1, width: 540, height: 720 },
  'styling-10': {
    src: styling10,
    width: 540,
    height: 720,
  },
  'styling-11': {
    src: styling11,
    width: 540,
    height: 720,
  },
  'styling-12': {
    src: styling12,
    width: 540,
    height: 720,
  },
  'styling-2': { src: styling2, width: 540, height: 720 },
  'styling-3': { src: styling3, width: 540, height: 720 },
  'styling-4': { src: styling4, width: 540, height: 720 },
  'styling-5': { src: styling5, width: 540, height: 720 },
  'styling-6': { src: styling6, width: 540, height: 720 },
  'styling-7': { src: styling7, width: 540, height: 720 },
  'styling-8': { src: styling8, width: 540, height: 720 },
  'styling-9': { src: styling9, width: 540, height: 720 },
  'team-influencer-3': {
    src: teamInfluencer3,
    width: 540,
    height: 720,
  },
  'team-influencer-5': {
    src: teamInfluencer5,
    width: 540,
    height: 720,
  },
} as const;

export type BrandImageName = keyof typeof brandImages;
