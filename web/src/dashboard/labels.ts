import type { CountItem } from './types';

export function safeHttpUrl(raw: unknown): string | null {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

export function attachLogoFallback(root: HTMLElement): void {
  root.querySelectorAll<HTMLImageElement>('img[data-fallback-src]').forEach((img) => {
    if (img.dataset.fallbackBound === '1') return;
    img.dataset.fallbackBound = '1';
    img.addEventListener('error', () => {
      const fallback = img.dataset.fallbackSrc;
      if (fallback && img.getAttribute('src') !== fallback) {
        img.setAttribute('src', fallback);
      }
    });
  });
}

export const fmt = (n: unknown): string => Number(n || 0).toLocaleString();
export const pct = (n: unknown): string => Number(n || 0).toFixed(1) + '%';
export const countNamed = (arr: CountItem[] | undefined, name: string): number => Number(arr?.find((x) => x.name === name)?.count || 0);

export const COUNTRY_META: Record<string, { name: string; color: string }> = {
  "CN": { name: "中国", color: "#de2910" },
  "HK": { name: "中国香港", color: "#e11d48" },
  "TW": { name: "中国台湾", color: "#0284c7" },
  "MO": { name: "中国澳门", color: "#059669" },
  "US": { name: "美国", color: "#1e40af" },
  "JP": { name: "日本", color: "#dc2626" },
  "SG": { name: "新加坡", color: "#e11d48" },
  "MY": { name: "马来西亚", color: "#f59e0b" },
  "GB": { name: "英国", color: "#1d4ed8" },
  "DE": { name: "德国", color: "#d97706" },
  "FR": { name: "法国", color: "#2563eb" },
  "CA": { name: "加拿大", color: "#dc2626" },
  "AU": { name: "澳大利亚", color: "#059669" },
  "KR": { name: "韩国", color: "#2563eb" },
  "RU": { name: "俄罗斯", color: "#0284c7" },
  "NL": { name: "荷兰", color: "#ea580c" },
  "IN": { name: "印度", color: "#ea580c" },
  "VN": { name: "越南", color: "#dc2626" },
  "TH": { name: "泰国", color: "#4f46e5" },
  "ID": { name: "印度尼西亚", color: "#dc2626" },
  "PH": { name: "菲律宾", color: "#2563eb" },
  "BR": { name: "巴西", color: "#16a34a" },
  "IT": { name: "意大利", color: "#15803d" },
  "ES": { name: "西班牙", color: "#eab308" },
  "SE": { name: "瑞典", color: "#0284c7" },
  "CH": { name: "瑞士", color: "#dc2626" },
  "PL": { name: "波兰", color: "#dc2626" },
  "UA": { name: "乌克兰", color: "#0284c7" },
  "IE": { name: "爱尔兰", color: "#16a34a" },
  "NZ": { name: "新西兰", color: "#1e40af" },
  "MX": { name: "墨西哥", color: "#16a34a" },
  "ZA": { name: "南非", color: "#059669" },
  "AR": { name: "阿根廷", color: "#38bdf8" },
  "TR": { name: "土耳其", color: "#dc2626" },
  "BE": { name: "比利时", color: "#d97706" },
  "AT": { name: "奥地利", color: "#dc2626" },
  "NO": { name: "挪威", color: "#dc2626" },
  "DK": { name: "丹麦", color: "#dc2626" },
  "FI": { name: "芬兰", color: "#1e40af" },
  "PT": { name: "葡萄牙", color: "#16a34a" },
  "CZ": { name: "捷克", color: "#1e40af" },
  "RO": { name: "罗马尼亚", color: "#1e40af" },
  "HU": { name: "匈牙利", color: "#16a34a" },
  "GR": { name: "希腊", color: "#1e40af" },
  "IL": { name: "以色列", color: "#0284c7" },
  "AE": { name: "阿联酋", color: "#16a34a" },
  "SA": { name: "沙特阿拉伯", color: "#16a34a" },
  "EG": { name: "埃及", color: "#d97706" },
  "CL": { name: "智利", color: "#dc2626" },
  "CO": { name: "哥伦比亚", color: "#eab308" },
  "PE": { name: "秘鲁", color: "#dc2626" },
  "PK": { name: "巴基斯坦", color: "#16a34a" },
  "BD": { name: "孟加拉国", color: "#16a34a" },
  "NG": { name: "尼日利亚", color: "#16a34a" },
  "KE": { name: "肯尼亚", color: "#dc2626" },
  "AD": { name: "安道尔", color: "#2563eb" },
  "AF": { name: "阿富汗", color: "#15803d" },
  "AG": { name: "安提瓜和巴布达", color: "#dc2626" },
  "AI": { name: "安圭拉", color: "#1e40af" },
  "AL": { name: "阿尔巴尼亚", color: "#dc2626" },
  "AM": { name: "亚美尼亚", color: "#d97706" },
  "AO": { name: "安哥拉", color: "#dc2626" },
  "AQ": { name: "南极洲", color: "#0284c7" },
  "AS": { name: "美属萨摩亚", color: "#1e40af" },
  "AW": { name: "阿鲁巴", color: "#0284c7" },
  "AX": { name: "奥兰群岛", color: "#1e40af" },
  "AZ": { name: "阿塞拜疆", color: "#0284c7" },
  "BA": { name: "波黑", color: "#1e40af" },
  "BB": { name: "巴巴多斯", color: "#1e40af" },
  "BF": { name: "布基纳法索", color: "#dc2626" },
  "BG": { name: "保加利亚", color: "#16a34a" },
  "BH": { name: "巴林", color: "#dc2626" },
  "BI": { name: "布隆迪", color: "#dc2626" },
  "BJ": { name: "贝宁", color: "#16a34a" },
  "BL": { name: "圣巴泰勒米", color: "#1e40af" },
  "BM": { name: "百慕大", color: "#dc2626" },
  "BN": { name: "文莱", color: "#eab308" },
  "BO": { name: "玻利维亚", color: "#dc2626" },
  "BQ": { name: "荷兰加勒比", color: "#1e40af" },
  "BS": { name: "巴哈马", color: "#0284c7" },
  "BT": { name: "不丹", color: "#ea580c" },
  "BV": { name: "布韦岛", color: "#1e40af" },
  "BW": { name: "博茨瓦纳", color: "#0284c7" },
  "BY": { name: "白俄罗斯", color: "#dc2626" },
  "BZ": { name: "伯利兹", color: "#1e40af" },
  "CC": { name: "科科斯群岛", color: "#16a34a" },
  "CD": { name: "刚果(金)", color: "#0284c7" },
  "CF": { name: "中非", color: "#16a34a" },
  "CG": { name: "刚果(布)", color: "#16a34a" },
  "CI": { name: "科特迪瓦", color: "#ea580c" },
  "CK": { name: "库克群岛", color: "#1e40af" },
  "CM": { name: "喀麦隆", color: "#16a34a" },
  "CR": { name: "哥斯达黎加", color: "#1e40af" },
  "CU": { name: "古巴", color: "#dc2626" },
  "CV": { name: "佛得角", color: "#1e40af" },
  "CW": { name: "库拉索", color: "#1e40af" },
  "CX": { name: "圣诞岛", color: "#16a34a" },
  "CY": { name: "塞浦路斯", color: "#ea580c" },
  "DJ": { name: "吉布提", color: "#0284c7" },
  "DM": { name: "多米尼克", color: "#16a34a" },
  "DO": { name: "多米尼加", color: "#1e40af" },
  "DZ": { name: "阿尔及利亚", color: "#16a34a" },
  "EC": { name: "厄瓜多尔", color: "#eab308" },
  "EE": { name: "爱沙尼亚", color: "#0284c7" },
  "EH": { name: "西撒哈拉", color: "#16a34a" },
  "ER": { name: "厄立特里亚", color: "#dc2626" },
  "ET": { name: "埃塞俄比亚", color: "#16a34a" },
  "FJ": { name: "斐济", color: "#0284c7" },
  "FK": { name: "马尔维纳斯群岛", color: "#1e40af" },
  "FM": { name: "密克罗尼西亚", color: "#0284c7" },
  "FO": { name: "法罗群岛", color: "#1e40af" },
  "GA": { name: "加蓬", color: "#16a34a" },
  "GD": { name: "格林纳达", color: "#dc2626" },
  "GE": { name: "格鲁吉亚", color: "#dc2626" },
  "GF": { name: "法属圭亚那", color: "#16a34a" },
  "GG": { name: "根西岛", color: "#1e40af" },
  "GH": { name: "加纳", color: "#dc2626" },
  "GI": { name: "直布罗陀", color: "#dc2626" },
  "GL": { name: "格陵兰", color: "#dc2626" },
  "GM": { name: "冈比亚", color: "#1e40af" },
  "GN": { name: "几内亚", color: "#dc2626" },
  "GP": { name: "瓜德罗普", color: "#1e40af" },
  "GQ": { name: "赤道几内亚", color: "#16a34a" },
  "GS": { name: "南乔治亚", color: "#1e40af" },
  "GT": { name: "危地马拉", color: "#0284c7" },
  "GU": { name: "关岛", color: "#1e40af" },
  "GW": { name: "几内亚比绍", color: "#dc2626" },
  "GY": { name: "圭亚那", color: "#16a34a" },
  "HM": { name: "赫德岛", color: "#1e40af" },
  "HN": { name: "洪都拉斯", color: "#0284c7" },
  "HR": { name: "克罗地亚", color: "#dc2626" },
  "HT": { name: "海地", color: "#1e40af" },
  "IM": { name: "马恩岛", color: "#dc2626" },
  "IO": { name: "英属印度洋领地", color: "#1e40af" },
  "IQ": { name: "伊拉克", color: "#dc2626" },
  "IR": { name: "伊朗", color: "#16a34a" },
  "IS": { name: "冰岛", color: "#1e40af" },
  "JE": { name: "泽西岛", color: "#dc2626" },
  "JM": { name: "牙买加", color: "#16a34a" },
  "JO": { name: "约旦", color: "#dc2626" },
  "KG": { name: "吉尔吉斯斯坦", color: "#dc2626" },
  "KH": { name: "柬埔寨", color: "#1e40af" },
  "KI": { name: "基里巴斯", color: "#dc2626" },
  "KM": { name: "科摩罗", color: "#16a34a" },
  "KN": { name: "圣基茨和尼维斯", color: "#16a34a" },
  "KP": { name: "朝鲜", color: "#dc2626" },
  "KW": { name: "科威特", color: "#16a34a" },
  "KY": { name: "开曼群岛", color: "#1e40af" },
  "KZ": { name: "哈萨克斯坦", color: "#0284c7" },
  "LA": { name: "老挝", color: "#dc2626" },
  "LB": { name: "黎巴嫩", color: "#dc2626" },
  "LC": { name: "圣卢西亚", color: "#0284c7" },
  "LI": { name: "列支敦士登", color: "#1e40af" },
  "LK": { name: "斯里兰卡", color: "#ea580c" },
  "LR": { name: "利比里亚", color: "#dc2626" },
  "LS": { name: "莱索托", color: "#1e40af" },
  "LT": { name: "立陶宛", color: "#eab308" },
  "LU": { name: "卢森堡", color: "#0284c7" },
  "LV": { name: "拉脱维亚", color: "#991b1b" },
  "LY": { name: "利比亚", color: "#16a34a" },
  "MA": { name: "摩洛哥", color: "#dc2626" },
  "MC": { name: "摩纳哥", color: "#dc2626" },
  "MD": { name: "摩尔多瓦", color: "#1e40af" },
  "ME": { name: "黑山", color: "#dc2626" },
  "MF": { name: "法属圣马丁", color: "#1e40af" },
  "MG": { name: "马达加斯加", color: "#dc2626" },
  "MH": { name: "马绍尔群岛", color: "#1e40af" },
  "MK": { name: "北马其顿", color: "#dc2626" },
  "ML": { name: "马里", color: "#16a34a" },
  "MM": { name: "缅甸", color: "#eab308" },
  "MN": { name: "蒙古", color: "#dc2626" },
  "MP": { name: "北马里亚纳", color: "#1e40af" },
  "MQ": { name: "马提尼克", color: "#1e40af" },
  "MR": { name: "毛里塔尼亚", color: "#16a34a" },
  "MS": { name: "蒙特塞拉特", color: "#1e40af" },
  "MT": { name: "马耳他", color: "#dc2626" },
  "MU": { name: "毛里求斯", color: "#dc2626" },
  "MV": { name: "马尔代夫", color: "#dc2626" },
  "MW": { name: "马拉维", color: "#dc2626" },
  "MZ": { name: "莫桑比克", color: "#16a34a" },
  "NA": { name: "纳米比亚", color: "#1e40af" },
  "NC": { name: "新喀里多尼亚", color: "#1e40af" },
  "NE": { name: "尼日尔", color: "#ea580c" },
  "NF": { name: "诺福克岛", color: "#16a34a" },
  "NI": { name: "尼加拉瓜", color: "#0284c7" },
  "NP": { name: "尼泊尔", color: "#dc2626" },
  "NR": { name: "瑙鲁", color: "#1e40af" },
  "NU": { name: "纽埃", color: "#eab308" },
  "OM": { name: "阿曼", color: "#dc2626" },
  "PA": { name: "巴拿马", color: "#1e40af" },
  "PF": { name: "法属波利尼西亚", color: "#dc2626" },
  "PG": { name: "巴布亚新几内亚", color: "#dc2626" },
  "PM": { name: "圣皮埃尔和密克隆", color: "#1e40af" },
  "PN": { name: "皮特凯恩群岛", color: "#1e40af" },
  "PR": { name: "波多黎各", color: "#1e40af" },
  "PS": { name: "巴勒斯坦", color: "#16a34a" },
  "PW": { name: "帕劳", color: "#0284c7" },
  "PY": { name: "巴拉圭", color: "#dc2626" },
  "QA": { name: "卡塔尔", color: "#991b1b" },
  "RE": { name: "留尼汪", color: "#1e40af" },
  "RS": { name: "塞尔维亚", color: "#dc2626" },
  "RW": { name: "卢旺达", color: "#0284c7" },
  "SB": { name: "所罗门群岛", color: "#16a34a" },
  "SC": { name: "塞舌尔", color: "#0284c7" },
  "SD": { name: "苏丹", color: "#dc2626" },
  "SH": { name: "圣赫勒拿", color: "#1e40af" },
  "SI": { name: "斯洛文尼亚", color: "#1e40af" },
  "SJ": { name: "斯瓦尔巴", color: "#dc2626" },
  "SK": { name: "斯洛伐克", color: "#1e40af" },
  "SL": { name: "塞拉利昂", color: "#16a34a" },
  "SM": { name: "圣马力诺", color: "#0284c7" },
  "SN": { name: "塞内加尔", color: "#16a34a" },
  "SO": { name: "索马里", color: "#0284c7" },
  "SR": { name: "苏里南", color: "#16a34a" },
  "SS": { name: "南苏丹", color: "#dc2626" },
  "ST": { name: "圣多美和普林西比", color: "#16a34a" },
  "SV": { name: "萨尔瓦多", color: "#0284c7" },
  "SX": { name: "荷属圣马丁", color: "#1e40af" },
  "SY": { name: "叙利亚", color: "#dc2626" },
  "SZ": { name: "斯威士兰", color: "#1e40af" },
  "TC": { name: "特克斯和凯科斯", color: "#1e40af" },
  "TD": { name: "乍得", color: "#1e40af" },
  "TF": { name: "法属南部领地", color: "#1e40af" },
  "TG": { name: "多哥", color: "#16a34a" },
  "TJ": { name: "塔吉克斯坦", color: "#dc2626" },
  "TK": { name: "托克劳", color: "#1e40af" },
  "TL": { name: "东帝汶", color: "#dc2626" },
  "TM": { name: "土库曼斯坦", color: "#16a34a" },
  "TN": { name: "突尼斯", color: "#dc2626" },
  "TO": { name: "汤加", color: "#dc2626" },
  "TT": { name: "特立尼达和多巴哥", color: "#dc2626" },
  "TV": { name: "图瓦卢", color: "#0284c7" },
  "TZ": { name: "坦桑尼亚", color: "#16a34a" },
  "UG": { name: "乌干达", color: "#eab308" },
  "UM": { name: "美属边远小岛", color: "#1e40af" },
  "UY": { name: "乌拉圭", color: "#0284c7" },
  "UZ": { name: "乌兹别克斯坦", color: "#0284c7" },
  "VA": { name: "梵蒂冈", color: "#eab308" },
  "VC": { name: "圣文森特和格林纳丁斯", color: "#0284c7" },
  "VE": { name: "委内瑞拉", color: "#eab308" },
  "VG": { name: "英属维尔京群岛", color: "#1e40af" },
  "VI": { name: "美属维尔京群岛", color: "#1e40af" },
  "VU": { name: "瓦努阿图", color: "#dc2626" },
  "WF": { name: "瓦利斯和富图纳", color: "#dc2626" },
  "WS": { name: "萨摩亚", color: "#dc2626" },
  "YE": { name: "也门", color: "#dc2626" },
  "YT": { name: "马约特", color: "#1e40af" },
  "ZM": { name: "赞比亚", color: "#16a34a" },
  "ZW": { name: "津巴布韦", color: "#16a34a" },
  "GLOBAL": { name: "全球网络", color: "#64748b" },
  "UNKNOWN": { name: "未知地区", color: "#64748b" },
};

export const PROVINCE_NAMES: Record<string, string> = {
  // 国内省份与直辖市
  Guangdong: '广东',
  Zhejiang: '浙江',
  Jiangsu: '江苏',
  Beijing: '北京',
  Shanghai: '上海',
  Sichuan: '四川',
  Shandong: '山东',
  Hubei: '湖北',
  Hunan: '湖南',
  Fujian: '福建',
  Henan: '河南',
  Hebei: '河北',
  Shaanxi: '陕西',
  Anhui: '安徽',
  Chongqing: '重庆',
  Tianjin: '天津',
  Liaoning: '辽宁',
  Jiangxi: '江西',
  Guangxi: '广西',
  Yunnan: '云南',
  Heilongjiang: '黑龙江',
  Jilin: '吉林',
  Shanxi: '山西',
  Guizhou: '贵州',
  Gansu: '甘肃',
  Hainan: '海南',
  'Inner Mongolia': '内蒙古',
  Xinjiang: '新疆',
  Ningxia: '宁夏',
  Qinghai: '青海',
  Tibet: '西藏',

  // 常用海外热门省州 / 地区
  Tokyo: '东京',
  Osaka: '大阪',
  Kyoto: '京都',
  California: '加州',
  Virginia: '弗吉尼亚',
  Washington: '华盛顿州',
  Arizona: '亚利桑那',
  'New York': '纽约州',
  Texas: '德克萨斯',
  Florida: '佛罗里达',
  Illinois: '伊利诺伊',
  Massachusetts: '马萨诸塞',
  Pennsylvania: '宾夕法尼亚',
  Ohio: '俄亥俄',
  Georgia: '佐治亚',
  Michigan: '密歇根',
  'North Carolina': '北卡罗来纳',
  'New Jersey': '新泽西',
  Colorado: '科罗拉多',
  Oregon: '俄勒冈',
  Taiwan: '台湾',
  'Hong Kong': '香港',
  Macau: '澳门',
  Seoul: '首尔',
  'Gyeonggi-do': '京畿道',
  England: '英格兰',
  Ontario: '安大略',
  Quebec: '魁北克',
  'British Columbia': '不列颠哥伦比亚',
  'New South Wales': '新南威尔士',
  Victoria: '维多利亚',
  Bavaria: '巴伐利亚',
  'Île-de-France': '法兰西岛',
  Paris: '巴黎',
  Moscow: '莫斯科',
  'Saint Petersburg': '圣彼得堡',
  Selangor: '雪兰莪',
  'Kuala Lumpur': '吉隆坡',
  Bangkok: '曼谷',
  Singapore: '新加坡',
};

const BRAND_COLORS: Record<string, string> = {
  qqmusic: '#10b981',
  netease: '#ef4444',
  kugou: '#3b82f6',
  kuwo: '#ca8a04',
  migu: '#db2777',
  spotify: '#1db954',
  applemusic: '#fa243c',
  ytmusic: '#ff0000',
  qishui: '#f59e0b',
  'plugin:musicfree': '#8b5cf6',
  musicfree: '#8b5cf6',
  plugin: '#8b5cf6',
  'plugin:bbplayer': '#fb7299',
  bbplayer: '#fb7299',
  official_web: '#0284c7',
  web: '#0284c7',
  official_cli: '#10b981',
  cli: '#10b981',
  anonymous_api: '#10b981',
  api: '#10b981',
  legacy_mixed: '#64748b',
  legacy_unknown: '#64748b',
  unknown_plugin: '#64748b',
  internal: '#64748b',
  desktop: '#6366f1',
  mobile: '#8b5cf6',
  tablet: '#06b6d4',
  chrome: '#ea4335',
  edge: '#0078d7',
  safari: '#0284c7',
  firefox: '#f97316',
  opera: '#ff1b2d',
  vivaldi: '#ef3939',
  brave: '#fb542b',
  qqbrowser: '#2563eb',
  wechat: '#07c160',
  arkweb: '#cf0a2c',
  huawei_browser: '#cf0a2c',
  miui_browser: '#ff6700',
  vivo_browser: '#415fff',
  oppo_browser: '#008753',
  honor_browser: '#0066cc',
  samsung_browser: '#1428a0',
  quark: '#0ea5e9',
  uc: '#ff8200',
  ucbrowser: '#ff8200',
  '360': '#00c458',
  sogou: '#fb6022',
  via: '#2c3e50',
  xbrowser: '#1e88e5',
  '115_browser': '#2777f8',
  slbrowser: '#8b5cf6',
  bot_crawler: '#64748b',
  windows: '#0078d7',
  android: '#22c55e',
  ios: '#6366f1',
  macos: '#a855f7',
  linux: '#f59e0b',
  harmonyos: '#cf0a2c',
  xlsx: '#10b981',
  csv: '#3b82f6',
  txt: '#06b6d4',
  json: '#f59e0b',
  m3u8: '#8b5cf6',
  clean_link: '#10b981',
  markdown: '#3b82f6',
  '<500ms': '#10b981',
  '500-1000ms': '#06b6d4',
  '1-3s': '#3b82f6',
  '3-5s': '#f59e0b',
  '5s+': '#ef4444',
  primary: '#10b981',
  fallback: '#f59e0b',
  unsupported_url: '#f59e0b',
  incomplete_playlist: '#f97316',
  playlist_not_found: '#ef4444',
  invalid_input: '#e11d48',
  parse_error: '#dc2626',
  upstream_timeout: '#b91c1c',
  rate_limited: '#a855f7',
  forbidden: '#be123c',
};

const AUTO_PALETTE = [
  '#3b82f6', '#10b981', '#8b5cf6', '#f59e0b', '#06b6d4',
  '#ec4899', '#14b8a6', '#f97316', '#6366f1', '#84cc16',
  '#a855f7', '#0ea5e9', '#e11d48', '#d946ef', '#059669',
  '#2563eb', '#7c3aed', '#d97706', '#4f46e5', '#0284c7',
];

export function getBrandColor(key: string | null | undefined): string {
  const safeKey = String(key ?? '').trim();
  if (!safeKey) return '#94a3b8';
  const k = safeKey.toLowerCase();
  if (Object.prototype.hasOwnProperty.call(BRAND_COLORS, k)) return BRAND_COLORS[k];
  if (Object.prototype.hasOwnProperty.call(COUNTRY_META, safeKey)) return COUNTRY_META[safeKey].color;
  let hash = 0;
  for (let i = 0; i < safeKey.length; i++) {
    hash = (hash << 5) - hash + safeKey.charCodeAt(i);
    hash |= 0;
  }
  return AUTO_PALETTE[Math.abs(hash) % AUTO_PALETTE.length];
}

export function formatHumanLabel(val: string | null | undefined): string {
  const s = String(val ?? '').trim();
  if (!s) return '—';
  if (Object.prototype.hasOwnProperty.call(COUNTRY_META, s)) return COUNTRY_META[s].name;
  if (Object.prototype.hasOwnProperty.call(PROVINCE_NAMES, s)) return PROVINCE_NAMES[s];
  const map: Record<string, string> = {
    // 客户端 Client
    official_web: 'Playlist Out Web',
    official_cli: 'Playlist Out CLI',
    anonymous_api: '公共开放 API',
    musicfree: 'MusicFree 插件',
    'plugin:musicfree': 'MusicFree 插件',
    bbplayer: 'BBPlayer 播放器',
    'plugin:bbplayer': 'BBPlayer 播放器',
    legacy_unknown: '未标记历史端',
    unknown_plugin: '未登记插件',
    internal: '内部探活调度',

    // 来源渠道 Channel
    web: '网页端',
    cli: '命令行',
    plugin: '播放器插件',
    api: '开放接口',
    legacy_mixed: '未标记历史端',

    // 目标音乐平台 Platform
    qqmusic: 'QQ 音乐',
    netease: '网易云音乐',
    kugou: '酷狗音乐',
    kuwo: '酷我音乐',
    migu: '咪咕音乐',
    spotify: 'Spotify',
    applemusic: 'Apple Music',
    ytmusic: 'YouTube Music',
    qishui: '汽水音乐',
    auto: '全自动识别',
    unknown: '未识别平台',
    none: '全局汇总',

    // 用户输入方式 Requested Type
    web_url: '标准网页链接',
    mobile_share: '移动端分享口令/短链',
    mobile_share_link: '移动端分享口令/短链',
    raw_id: '纯歌单 ID',
    other: '其他输入',

    // 解析链路通道 Provider Path
    primary: '主解析通道',
    fallback: '备用重试通道',

    // 耗时区间 Latency Bucket
    '<500ms': '< 500ms 极速',
    '500-1000ms': '500ms - 1s 良好',
    '500ms_1s': '500ms - 1s 良好',
    '1-3s': '1s - 3s 正常',
    '1s_3s': '1s - 3s 正常',
    '3-5s': '3s - 5s 迟缓',
    '3s_5s': '3s - 5s 迟缓',
    '5s+': '≥ 5s 超时风险',
    '>5s': '≥ 5s 超时风险',

    // 失败触发阶段 Failure Stage
    input: '参数输入校验',
    client: '上游网络请求',
    normalize: '数据清洗归一',
    upstream: '上游服务限制',
    input_validation: '参数输入校验',
    routing: '路由识别分发',
    short_link_resolution: '短链重定向解析',
    playlist_resolution: '歌单详情解析',
    user_resolution: '用户歌单解析',
    disambiguation_probe: '跨平台消歧探测',
    provider_fetch: '上游平台请求',
    finalization: '结果收尾处理',

    // 失败错误代码 Failure Code
    UNSUPPORTED_URL: '不支持的链接格式',
    unsupported_url: '不支持的链接格式',
    unsupported_platform: '不支持的音乐平台',
    INCOMPLETE_PLAYLIST: '部分曲目需登录或受限',
    incomplete_playlist: '部分曲目需登录或受限',
    PLAYLIST_NOT_FOUND: '歌单不存在或已删除',
    playlist_not_found: '歌单不存在或已删除',
    user_not_found: '用户主页或歌单不存在',
    INVALID_INPUT: '输入参数非法',
    invalid_input: '输入参数非法',
    PARSE_ERROR: '上游协议解析异常',
    parse_error: '上游协议解析异常',
    upstream_error: '上游平台响应异常',
    UPSTREAM_TIMEOUT: '上游响应超时',
    upstream_timeout: '上游响应超时',
    RATE_LIMITED: '触发访问频控',
    rate_limited: '触发访问频控',
    FORBIDDEN: '上游访问被拒绝',
    forbidden: '上游访问被拒绝',
    ambiguous_input: '输入存在歧义需消歧',
    internal_error: '服务端内部异常',

    // 失败细分原因 Failure Reason
    upstream_risk_control: '上游风控拦截',
    private_playlist: '私密歌单限制',
    missing_playlist_id: '残缺链接缺少歌单 ID',

    // 导出文件格式 Export Format
    xlsx: 'Excel 表格 (.xlsx)',
    csv: 'CSV 表格 (.csv)',
    txt: '纯文本清单 (.txt)',
    json: 'JSON 数据 (.json)',
    m3u8: 'M3U8 播放列表 (.m3u8)',
    markdown: 'Markdown 表格 (.md)',
    clean_link: '去参净链',

    // 剪贴板复制模式 Clipboard Mode
    title: '仅歌曲名',
    title_artist: '歌名 - 歌手',
    'title-artist': '歌名 - 歌手',
    title_artist_album: '歌名 - 歌手 - 专辑',
    'title-artist-album': '歌名 - 歌手 - 专辑',

    // 导出歌单规模 Playlist Size
    '1-50': '1 - 50 首',
    '51-200': '51 - 200 首',
    '201-500': '201 - 500 首',
    '501-1000': '501 - 1000 首',
    '1000+': '1000+ 首',

    // 安全风控原因 Quarantine Reason
    auto_quarantined_bot_ua: '自动化爬虫拦截',
    crawler_script_abuse_chengdu_api: '高频脚本抓取拦截',
    auto_quarantined_direct_api: '异常直调频控隔离',

    // 终端设备类型 Device Class
    desktop: '桌面电脑',
    mobile: '移动手机',
    tablet: '平板设备',
    bot_crawler: '网络爬虫 / 机器人',

    // 操作系统 OS Family
    windows: 'Windows',
    android: 'Android',
    ios: 'iOS',
    macos: 'macOS',
    linux: 'Linux',
    harmonyos: 'HarmonyOS (鸿蒙)',

    // 浏览器族 Browser Family
    chrome: 'Chrome',
    edge: 'Edge',
    safari: 'Safari',
    firefox: 'Firefox',
    opera: 'Opera',
    vivaldi: 'Vivaldi',
    brave: 'Brave',
    arc: 'Arc',
    yandex: 'Yandex',
    qqbrowser: 'QQ 浏览器',
    wechat: '微信内置浏览器',
    arkweb: '华为浏览器',
    huawei_browser: '华为浏览器',
    miui_browser: '小米浏览器',
    vivo_browser: 'Vivo 浏览器',
    oppo_browser: 'OPPO 浏览器',
    honor_browser: '荣耀浏览器',
    samsung_browser: '三星浏览器',
    quark: '夸克浏览器',
    uc: 'UC 浏览器',
    ucbrowser: 'UC 浏览器',
    '360': '360 浏览器',
    sogou: '搜狗浏览器',
    slbrowser: '联想浏览器',
    via: 'Via 浏览器',
    xbrowser: 'X 浏览器',
    '115_browser': '115 浏览器',
    baidubrowser: '百度浏览器',
    baidu_browser: '百度浏览器',
  };
  return map[s] || s;
}

export function formatBrowserLabel(val: string): string {
  const s = String(val || '').trim();
  if (!s) return '—';
  if (s.toLowerCase() === 'other') return '其他浏览器';
  return formatHumanLabel(s);
}

export function formatDeviceLabel(val: string): string {
  const s = String(val || '').trim();
  if (!s) return '—';
  if (s.toLowerCase() === 'other') return '其他设备';
  return formatHumanLabel(s);
}

export function formatOsLabel(val: string): string {

  const s = String(val || '').trim();
  if (!s) return '—';
  if (s.toLowerCase() === 'other') return '其他系统';
  return formatHumanLabel(s);
}

export function formatReferrerLabel(raw: string): string {

  if (!raw) return '直接访问 Direct';
  const s = String(raw).trim().toLowerCase();
  if (s === 'direct' || s === 'none' || s === '(direct)' || s === 'unknown' || s === '') {
    return '直接访问 Direct (书签/外链/APP)';
  }
  if (s.includes('github')) return 'GitHub 开源代码库 (github.com)';
  if (s.includes('google')) return 'Google 搜索引擎 (google.com)';
  if (s.includes('bing')) return '必应 Bing 搜索 (bing.com)';
  if (s.includes('baidu')) return '百度搜索 (baidu.com)';
  if (s.includes('bilibili')) return '哔哩哔哩 Bilibili (bilibili.com)';
  if (s.includes('v2ex')) return 'V2EX 开发者社区 (v2ex.com)';
  if (s.includes('zhihu')) return '知乎社区 (zhihu.com)';
  if (s.includes('weibo')) return '新浪微博 (weibo.com)';
  if (s.includes('twitter') || s.includes('t.co') || s === 'x.com') return 'X / Twitter (x.com)';
  if (s.includes('linux.do')) return 'LINUX DO 社区 (linux.do)';
  if (s.includes('nodeseek')) return 'NodeSeek 社区 (nodeseek.com)';
  if (s.includes('douban')) return '豆瓣 (douban.com)';
  if (s.startsWith('http://') || s.startsWith('https://')) {
    try {
      const u = new URL(raw);
      return u.hostname;
    } catch {
      return raw;
    }
  }
  return raw;
}
