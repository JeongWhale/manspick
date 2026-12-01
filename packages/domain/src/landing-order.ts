// 랜딩 추천과 루시 결제창에서 사용하는 패키지·옵션 가격과 주문 구성입니다.
export const landingPackages = [
  { id: 'one', name: 'ONE', price: 85000, originalPrice: 120000, duration: 90, outfits: 1 },
  { id: 'hybrid', name: 'HYBRID', price: 160000, originalPrice: 210000, duration: 120, outfits: 2 },
  {
    id: 'allday',
    name: 'ALL DAY',
    price: 500000,
    originalPrice: 890000,
    duration: 300,
    outfits: 4,
  },
] as const;

export const landingAddons = [
  { id: 'rental', key: 'clothes-rental', label: '인플루언서 의류 대여', price: 25000 },
  { id: 'outfit', key: 'clothes-brand', label: '브랜드 1코디 제작', price: 50000 },
  { id: 'lecture', key: 'lecture', label: '스마트폰 사진 강의', price: 50000 },
  { id: 'hair', key: 'hair', label: '헤어 & 메이크업', price: 70000 },
  { id: 'ai', key: 'ai', label: 'AI 프로필 2장', price: 70000 },
  { id: 'shopping', key: 'shopping', label: '오프라인 동행쇼핑', price: 100000 },
  { id: 'dslr', key: 'dslr', label: 'DSLR 스냅 촬영', price: 120000 },
] as const;

export type LandingSelection = {
  pkg: string;
  'clothes-rental': number;
  'clothes-brand': number;
  addons: string[];
};

function outfitQuantity(raw: unknown, maximum: number) {
  const n =
    typeof raw === 'number' || (typeof raw === 'string' && /^\d+$/.test(raw)) ? Number(raw) : 0;
  return Number.isSafeInteger(n) ? Math.max(0, Math.min(maximum, n)) : 0;
}

export function buildLandingOrder(input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const raw = input as Record<string, unknown>;
  const pack = landingPackages.find((offer) => offer.id === raw.pkg);
  if (!pack) return null;
  const selection: LandingSelection = {
    pkg: pack.id,
    'clothes-rental': outfitQuantity(raw['clothes-rental'], pack.outfits),
    'clothes-brand': outfitQuantity(raw['clothes-brand'], pack.outfits),
    addons: [],
  };
  const lines: { id: string; label: string; price: number }[] = [];
  for (const addon of landingAddons) {
    if (addon.key === 'clothes-rental' || addon.key === 'clothes-brand') {
      const quantity = selection[addon.key];
      if (quantity)
        lines.push({
          id: addon.id,
          label: `${addon.label} ×${quantity}`,
          price: addon.price * quantity,
        });
    }
  }
  // 결제통보의 주문 코드가 이전 사이트에서 발급된 순서도 보존합니다.
  for (const key of new Set(Array.isArray(raw.addons) ? raw.addons : [])) {
    const addon = landingAddons.find((item) => item.id === item.key && item.key === key);
    if (!addon) continue;
    selection.addons.push(addon.key);
    lines.push({ id: addon.id, label: addon.label, price: addon.price });
  }
  const amount = lines.reduce((total, line) => total + line.price, Number(pack.price));
  const code = [
    pack.id,
    selection['clothes-rental'],
    selection['clothes-brand'],
    selection.addons.join(','),
  ].join('|');
  return {
    pkg: pack.id,
    pack,
    selection,
    lines,
    amount,
    code,
    productName: `맨즈픽 ${pack.name} 패키지${lines.length ? ` 외 ${lines.length}건` : ''}`,
  };
}

export type LandingOrder = NonNullable<ReturnType<typeof buildLandingOrder>>;

export function parseLandingOrderCode(code: unknown) {
  if (typeof code !== 'string') return null;
  const [pkg, rental, brand, addons] = code.split('|');
  const order = buildLandingOrder({
    pkg,
    'clothes-rental': rental,
    'clothes-brand': brand,
    addons: addons?.split(','),
  });
  return order?.code === code ? order : null;
}
