/**
 * Controlled vocabulary for the tech-only Shopping MVP.
 *
 * Every tag has an id and a human label. Models may only map free text onto
 * these ids; they never invent catalogue tags. Brands are real consumer-tech
 * brands used as demo catalogue data, not a fictional store identity.
 */

export const CATEGORIES = {
  laptop: { label: '筆電', plural: '筆電', icon: 'laptop', tone: '#DCE3EA', accent: '#31536A' },
  smartphone: { label: '手機', plural: '手機', icon: 'phone', tone: '#F1DED5', accent: '#9A4A2F' },
  headphones: { label: '耳機', plural: '耳機', icon: 'headphones', tone: '#DED9EF', accent: '#55447A' },
  smartwatch: { label: '智慧手錶', plural: '智慧手錶', icon: 'watch', tone: '#DDE7DF', accent: '#356046' },
  tablet: { label: '平板', plural: '平板', icon: 'tablet', tone: '#EFE3C8', accent: '#7A5F22' },
};

export const HARD_FEATURES = {
  waterproof: { label: '防水防塵', description: '具備 IP 防水防塵或抗水規格' },
  noise_cancelling: { label: '主動降噪', description: '具備主動降噪（ANC）功能' },
  quick_charge: { label: '快速充電', description: '支援短時間快速充電' },
  stylus: { label: '支援觸控筆', description: '支援觸控筆或隨附觸控筆' },
  cellular: { label: '5G/LTE 行動網路', description: '支援 eSIM 或實體 SIM 的行動網路版本' },
  discrete_gpu: { label: '獨立顯卡', description: '搭載獨立顯示晶片' },
  touchscreen: { label: '觸控螢幕', description: '螢幕支援觸控操作' },
};

export const SOFT_PREFERENCES = {
  lightweight: {
    label: '輕便',
    instruction: 'How lightweight and easy to carry is this product for its category?',
    levels: ['明顯偏重，攜帶負擔大', '偏重', '一般', '輕盈', '非常輕盈，幾乎無負擔'],
  },
  performance: {
    label: '效能',
    instruction: 'How strong is the compute or processing performance of this product for its category and price?',
    levels: ['效能明顯不足', '偏弱', '一般', '強勁', '頂級效能'],
  },
  battery: {
    label: '長續航',
    instruction: 'How long does the battery last in real-world use for this product category?',
    levels: ['續航明顯不足', '偏短', '一般', '持久', '非常持久'],
  },
  display: {
    label: '螢幕素質',
    instruction: 'How good is the display quality (resolution, brightness, colour, refresh rate) for this product category?',
    levels: ['螢幕表現普通', '中規中矩', '不錯', '優秀', '頂級'],
  },
  camera: {
    label: '相機',
    instruction: 'How capable is the camera system (for a phone or tablet) compared with others in its category and price range?',
    levels: ['相機表現普通', '中規中矩', '不錯', '優秀', '頂級'],
  },
  value: {
    label: '性價比',
    instruction: 'Considering its price, specifications, rating and promotion, how good is the value for money?',
    levels: ['非常不划算', '偏貴', '價格合理', '划算', '非常超值'],
  },
  business: {
    label: '商務感',
    instruction: 'How suitable does this product look for business or professional settings?',
    levels: ['完全不適合正式場合', '偏休閒', '尚可', '適合商務', '非常適合商務場合'],
  },
  durable: {
    label: '耐用',
    instruction: 'How durable and well-built does this product appear from its materials, warranty and specifications?',
    levels: ['耐用度存疑', '一般', '尚可', '耐用', '非常耐用'],
  },
  style: {
    label: '外觀設計',
    instruction: 'How attractive and well-designed does this product look?',
    levels: ['外觀普通', '中規中矩', '不錯', '好看', '設計出眾'],
  },
  quiet: {
    label: '安靜',
    instruction: 'How quiet is this product in use (for example, low fan noise or good noise isolation)?',
    levels: ['運作或環境噪音明顯', '有點吵', '一般', '安靜', '非常安靜'],
  },
  comfortable: {
    label: '舒適',
    instruction: 'How comfortable would this product be to wear or use for extended periods?',
    levels: ['可能不舒服', '普普', '尚可', '舒適', '非常舒適'],
  },
  large_storage: {
    label: '大容量',
    instruction: 'How generous is the built-in storage capacity for this product category and price?',
    levels: ['容量明顯偏小', '偏小', '一般', '偏大', '容量非常大'],
  },
  gift: {
    label: '送禮',
    instruction: 'How suitable is this product as a thoughtful gift (packaging, presentation, universal appeal)?',
    levels: ['不太適合送禮', '普通', '尚可', '適合送禮', '非常適合送禮'],
  },
};

export const USE_CASES = {
  work: { label: '工作辦公', instruction: 'How well does this product fit office or work use?' },
  study: { label: '學習', instruction: 'How well does this product fit studying or schoolwork?' },
  gaming: { label: '遊戲', instruction: 'How well does this product fit gaming?' },
  creative: { label: '創作剪輯', instruction: 'How well does this product fit creative work such as photo editing, video editing or design?' },
  travel: { label: '旅行', instruction: 'How well does this product fit travelling?' },
  commute: { label: '通勤', instruction: 'How well does this product fit a daily commute?' },
  calls: { label: '會議通話', instruction: 'How well does this product fit calls and video meetings?' },
  fitness: { label: '運動健身', instruction: 'How well does this product fit exercise, running or gym training?' },
  home: { label: '居家娛樂', instruction: 'How well does this product fit entertainment at home?' },
  outdoor: { label: '戶外活動', instruction: 'How well does this product fit outdoor activities and hiking?' },
  photography: { label: '攝影拍照', instruction: 'How well does this product fit photography and video capture?' },
};

export const FIT_LEVELS = ['完全不符合', '不太符合', '普通', '符合', '非常符合'];

export const TARGET_USERS = {
  student: { label: '學生' },
  office_worker: { label: '上班族' },
  business_person: { label: '商務人士' },
  creator: { label: '創作者' },
  gamer: { label: '遊戲玩家' },
  athlete: { label: '運動愛好者' },
  traveler: { label: '旅行者' },
  child: { label: '兒童' },
  senior: { label: '長者' },
};

export const ORIGINS = {
  taiwan: '台灣',
  japan: '日本',
  china: '中國',
  germany: '德國',
  usa: '美國',
  vietnam: '越南',
  korea: '韓國',
  india: '印度',
  malaysia: '馬來西亞',
  thailand: '泰國',
  mexico: '墨西哥',
  italy: '義大利',
};

export const COLOR_IDS = [
  'black', 'gray', 'white', 'blue', 'green', 'beige', 'brown', 'pink', 'red', 'silver', 'yellow', 'purple', 'gold',
];

export const COLORS = {
  black: '黑色',
  gray: '灰色',
  white: '白色',
  blue: '藍色',
  green: '綠色',
  beige: '米色',
  brown: '棕色',
  pink: '粉色',
  red: '紅色',
  silver: '銀色',
  yellow: '黃色',
  purple: '紫色',
  gold: '金色',
};

export const MATERIALS = {
  aluminum: { label: '鋁合金', aliases: ['鋁合金', '鋁', 'aluminum', 'aluminium'] },
  titanium: { label: '鈦金屬', aliases: ['鈦', '鈦金屬', 'titanium'] },
  glass: { label: '玻璃', aliases: ['玻璃', 'glass'] },
  plastic: { label: '塑膠', aliases: ['塑膠', '塑料', 'plastic', 'polycarbonate'] },
  stainless_steel: { label: '不鏽鋼', aliases: ['不鏽鋼', '不銹鋼', 'stainless steel'] },
  leather: { label: '皮革', aliases: ['真皮', '皮革', '皮質', 'vegan leather', 'leather'] },
  fabric: { label: '織布', aliases: ['織布', '布料', 'fabric'] },
  silicone: { label: '矽膠', aliases: ['矽膠', 'silicone'] },
  ceramic: { label: '陶瓷', aliases: ['陶瓷', 'ceramic'] },
  carbon_fiber: { label: '碳纖維', aliases: ['碳纖維', 'carbon fiber', 'carbon fibre'] },
};

export const STYLES = {
  business: '商務',
  minimalist: '簡約',
  sporty: '運動',
  casual: '休閒',
  outdoor: '戶外',
  tech: '科技',
  vintage: '復古',
  cute: '可愛',
};

/** Real consumer-tech brands present in the seeded demo catalogue. */
export const BRANDS = [
  'Apple', 'ASUS', 'Acer', 'Dell', 'Lenovo', 'HP', 'MSI', 'Razer', 'Microsoft',
  'Samsung', 'Google', 'Sony', 'Xiaomi', 'Bose', 'Sennheiser', 'Anker',
  'Marshall', 'Garmin', 'Amazfit',
];

export const ORIGIN_BY_ID = Object.fromEntries(Object.entries(ORIGINS).map(([key, label]) => [label, key]));
export const TARGET_BY_ID = Object.fromEntries(Object.entries(TARGET_USERS).map(([key, item]) => [item.label, key]));

export const HARD_FEATURE_LABEL = Object.fromEntries(
  Object.entries(HARD_FEATURES).map(([key, item]) => [key, item.label]),
);
export const SOFT_LABEL = Object.fromEntries(
  Object.entries(SOFT_PREFERENCES).map(([key, item]) => [key, item.label]),
);
export const USE_CASE_LABEL = Object.fromEntries(
  Object.entries(USE_CASES).map(([key, item]) => [key, item.label]),
);

export function categoryLabel(category) {
  return CATEGORIES[category]?.label || category;
}
