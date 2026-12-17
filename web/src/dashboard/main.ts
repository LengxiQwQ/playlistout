/**
 * PlaylistOut Analytics & Review Maintainer Dashboard
 * Complete client-side application with authentication, in-memory slice engine,
 * interactive feedback status mutation, and forensic telemetry inspection.
 */

import { fetchSnapshot, updateFeedbackStatus, DashboardApiError } from './api';
import { getAuthToken, saveAuthToken, clearAuthToken, verifyAuthToken, isRemembered } from './auth';
import {
  buildAnalyticsSlice,
  LATENCY_BUCKET_ORDER,
  buildFeedbackSlice,
  buildQuarantineSlice,
  normalizeDauCompareMode,
  resolvePageFilterParams,
} from './engine';
import type {
  AnalyticsSnapshot,
  AnalyticsSlice,
  FeedbackRow,
  QuarantineRow,
  CountItem,
  DauCompareMode,
  FilterDimension,
  FilterParams,
} from './types';
import { PAGE_FILTER_CAPABILITIES } from './types';
import { isPage, panel, PAGES, shellStart, readLayout, saveLayout, type PageId } from './layout';
import { classicOverview, classicUsage, classicWeb, classicReliability, classicMigration } from './classic';
import { geoMarker } from './geo';
import { countDelta, rateDelta, columnsForBuckets, describeCell, LOW_SAMPLE, platformMovers, securityPoints, snapshotStatus, text as esc, trendPoints, type PlotPoint } from './visuals';
import { renderPlot } from './plot';
import theme from './theme.css?inline';
import classicTheme from './classic.css?inline';
import journalTokens from '../design/tokens.css?inline';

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

function attachLogoFallback(root: HTMLElement): void {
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

const DIMENSIONS: FilterDimension[] = ['channel', 'client', 'platform', 'country', 'region'];
const PAGE_SIZE = 25;
const channelLabel = (channel: string): string => ['unknown', 'none'].includes(channel) ? '未识别渠道' : formatHumanLabel(channel);

const fmt = (n: unknown): string => Number(n || 0).toLocaleString();
const pct = (n: unknown): string => Number(n || 0).toFixed(1) + '%';
const countNamed = (arr: CountItem[] | undefined, name: string): number => Number(arr?.find((x) => x.name === name)?.count || 0);

const COUNTRY_META: Record<string, { name: string; color: string }> = {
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

const PROVINCE_NAMES: Record<string, string> = {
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
  if (BRAND_COLORS[k]) return BRAND_COLORS[k];
  if (COUNTRY_META[safeKey]) return COUNTRY_META[safeKey].color;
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
  if (COUNTRY_META[s]) return COUNTRY_META[s].name;
  if (PROVINCE_NAMES[s]) return PROVINCE_NAMES[s];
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

function formatBrowserLabel(val: string): string {
  const s = String(val || '').trim();
  if (!s) return '—';
  if (s.toLowerCase() === 'other') return '其他浏览器';
  return formatHumanLabel(s);
}

function formatDeviceLabel(val: string): string {
  const s = String(val || '').trim();
  if (!s) return '—';
  if (s.toLowerCase() === 'other') return '其他设备';
  return formatHumanLabel(s);
}

function formatOsLabel(val: string): string {

  const s = String(val || '').trim();
  if (!s) return '—';
  if (s.toLowerCase() === 'other') return '其他系统';
  return formatHumanLabel(s);
}

function formatReferrerLabel(raw: string): string {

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

const DASHBOARD_CSS = `

:root {
  --bg: #f4f6fa; --p: #ffffff; --t: #1e293b; --m: #64748b; --l: #e2e8f0; --a: #206bc4;
  --g: #10b981; --r: #ef4444; --w: #f59e0b; --s: 0 1px 3px rgba(0,0,0,.05); --rad: 8px;
  --font: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #0f172a; --p: #1e293b; --t: #f8fafc; --m: #94a3b8; --l: #334155; --a: #3b82f6;
    --g: #34d399; --r: #f87171; --w: #fbbf24; --s: 0 1px 3px rgba(0,0,0,.3);
  }
}
* { box-sizing: border-box; }
html { overflow-y: scroll; scrollbar-gutter: stable; }
body { margin: 0; background: var(--bg); color: var(--t); font-family: var(--font); font-size: 13px; line-height: 1.5; }
button, select, input { font: inherit; color: inherit; }
.wrap { max-width: 1440px; margin: auto; padding: 14px 22px; }
.top { position: sticky; top: 0; z-index: 20; background: color-mix(in srgb, var(--p) 96%, transparent); backdrop-filter: blur(12px); border-bottom: 1px solid var(--l); box-shadow: var(--s); }
.head { display: flex; align-items: center; min-height: 50px; padding: 3px 0; }
.brand { display: flex; align-items: center; gap: 9px; flex-shrink: 0; text-decoration: none; color: inherit; cursor: pointer; transition: opacity .15s; background: transparent; }
.brand:hover { opacity: .8; }
.logo-img { width: 32px; height: 32px; border-radius: 8px; object-fit: contain; display: block; flex-shrink: 0; background: transparent; border: 0; box-shadow: none; }
.brand-info { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; }
h1 { margin: 0; font-size: 15px; font-weight: 800; letter-spacing: -.3px; line-height: 1.15; }
.badge-tag { font-size: 9.5px; font-weight: 700; padding: 0.5px 5px; border-radius: 4px; background: color-mix(in srgb, var(--a) 12%, transparent); color: var(--a); border: 1px solid color-mix(in srgb, var(--a) 25%, transparent); line-height: 1.2; }
.muted { font-size: 12px; color: var(--m); }
.headright { display: flex; align-items: center; gap: 10px; flex-shrink: 0; margin-left: auto; }
.health-dot { width: 9px; height: 9px; border-radius: 50%; background: var(--g); display: inline-block; flex-shrink: 0; box-shadow: 0 0 0 2px color-mix(in srgb, var(--g) 25%, transparent); cursor: help; transition: all .2s ease; }
.health-dot.bad { background: var(--r); box-shadow: 0 0 0 2px color-mix(in srgb, var(--r) 25%, transparent); }
.health-dot.loading { background: var(--w); box-shadow: 0 0 0 2px color-mix(in srgb, var(--w) 25%, transparent); }
.health { padding: 4px 9px; border: 1px solid var(--l); background: var(--p); border-radius: 999px; font-size: 11px; font-weight: 600; display: inline-flex; align-items: center; gap: 6px; min-width: 92px; justify-content: center; }
.health.good { color: var(--g); border-color: color-mix(in srgb, var(--g) 30%, transparent); background: color-mix(in srgb, var(--g) 8%, transparent); }
.health.bad { color: var(--r); border-color: color-mix(in srgb, var(--r) 30%, transparent); background: color-mix(in srgb, var(--r) 8%, transparent); }
.ghost { height: 30px; padding: 0 10px; border: 1px solid var(--l); border-radius: 7px; background: var(--p); cursor: pointer; font-size: 12px; font-weight: 500; box-shadow: var(--s); transition: background .15s, border-color .15s; display: inline-flex; align-items: center; justify-content: center; text-decoration: none; }
.ghost:hover { background: color-mix(in srgb, var(--p) 85%, var(--a)); border-color: var(--a); }
.ghost:disabled { opacity: 0.6; cursor: not-allowed; }
.tabs { display: flex; gap: 4px; align-items: center; padding: 0; margin: 0 0 0 16px; flex-shrink: 0; }
.tab { border: 1px solid transparent; border-radius: 8px; padding: 4px 10px; background: transparent; color: var(--m); cursor: pointer; white-space: nowrap; display: inline-flex; align-items: center; gap: 6px; transition: background .12s, color .12s, border-color .12s; outline: none; }
.tab:hover { color: var(--t); background: color-mix(in srgb, var(--p) 65%, transparent); border-color: var(--l); }
.tab.active { background: var(--p); color: var(--a); border-color: color-mix(in srgb, var(--a) 35%, var(--l)); }
.tab-icon { font-size: 14px; line-height: 1; display: flex; align-items: center; }
.tab-text { display: flex; flex-direction: column; align-items: flex-start; line-height: 1.15; text-align: left; }
.tab-title { font-size: 12px; font-weight: 600; color: inherit; }
.tab-sub { font-size: 9.5px; font-weight: 600; color: var(--m); letter-spacing: .3px; text-transform: uppercase; }
.tab.active .tab-sub { color: color-mix(in srgb, var(--a) 70%, var(--m)); }
.tab-badge { padding: 1px 5px; border-radius: 999px; font-size: 10px; font-weight: 700; background: var(--w); color: #fff; line-height: 1.2; margin-left: 2px; }
.filter-card { padding: 14px 16px; margin-bottom: 16px; background: var(--p); border: 1px solid var(--l); border-radius: var(--rad); box-shadow: var(--s); }
.filter-card-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 10px; padding-bottom: 8px; border-bottom: 1px solid var(--l); min-height: 36px; }
.filter-card-title { font-size: 12px; font-weight: 700; display: flex; align-items: center; gap: 6px; color: var(--t); white-space: nowrap; }
.scope-note-pill { font-size: 11px; color: var(--m); background: color-mix(in srgb, var(--p) 80%, var(--bg)); padding: 2px 8px; border-radius: 6px; border: 1px solid var(--l); font-weight: 500; }
.scope-note { padding: 8px 12px; border: 1px solid var(--l); border-radius: var(--rad); background: color-mix(in srgb, var(--p) 80%, var(--bg)); font-size: 11.5px; color: var(--m); line-height: 1.5; margin-bottom: 14px; }
.scope-note.warn { border-color: color-mix(in srgb, var(--w) 40%, transparent); color: var(--t); }
.toggle-switch { display: inline-flex; align-items: center; gap: 7px; cursor: pointer; user-select: none; font-size: 11.5px; font-weight: 600; padding: 2px 8px; border-radius: 6px; transition: background .15s; }
.toggle-switch:hover { background: color-mix(in srgb, var(--p) 80%, var(--a)); }
.toggle-switch input { position: absolute; opacity: 0; width: 0; height: 0; pointer-events: none; }
.toggle-slider { position: relative; width: 30px; height: 17px; background: var(--l); border-radius: 999px; transition: background .2s ease; flex-shrink: 0; }
.toggle-slider::after { content: ""; position: absolute; top: 2px; left: 2px; width: 13px; height: 13px; border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgba(0,0,0,.25); transition: transform .2s cubic-bezier(.4,0,.2,1); }
.toggle-switch input:checked + .toggle-slider { background: var(--g); }
.toggle-switch input:checked + .toggle-slider::after { transform: translateX(13px); }
.toggle-switch-text { font-size: 11.5px; font-weight: 600; color: var(--m); white-space: nowrap; }
.toggle-switch input:checked ~ .toggle-switch-text { color: var(--t); }
.filters { display: grid; grid-template-columns: repeat(5, minmax(130px, 1fr)) auto; gap: 8px; }
.date-field { grid-column: 1 / -1; padding-bottom: 12px; margin-bottom: 4px; border-bottom: 1px solid color-mix(in srgb, var(--l) 70%, transparent); }
.field label { display: block; font-size: 11px; color: var(--m); font-weight: 600; margin: 0 0 4px 2px; }
.field select, .field input { height: 34px; width: 100%; padding: 0 8px; border: 1px solid var(--l); border-radius: 7px; background: var(--p); font-size: 12px; }
.date-tools { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.date-group { display: flex; gap: 5px; align-items: center; flex-wrap: wrap; }
.date-group .date-label { font-size: 11px; color: var(--m); font-weight: 600; white-space: nowrap; }
.date-group input { width: 140px; height: 32px; }
.range { display: flex; gap: 4px; flex-wrap: wrap; }
.range button { height: 32px; padding: 0 9px; border: 1px solid var(--l); border-radius: 7px; background: var(--p); cursor: pointer; font-size: 12px; color: var(--m); transition: all .15s; }
.range button:hover { color: var(--t); border-color: var(--m); }
.range button.active { background: var(--a); color: #fff; border-color: var(--a); font-weight: 600; }
.page { display: none; min-height: calc(100vh - 220px); padding-bottom: 24px; }
.page.active { display: block; }
.section { display: flex; justify-content: space-between; align-items: end; margin: 16px 0 12px; }
.section h2 { margin: 0; font-size: 16px; font-weight: 700; }
.kpis { display: grid; grid-template-columns: repeat(6, 1fr); gap: 10px; margin-bottom: 14px; }
.card, .panel { background: var(--p); border: 1px solid var(--l); border-radius: var(--rad); box-shadow: var(--s); }
.kpi-card { padding: 12px 14px; display: flex; flex-direction: column; justify-content: space-between; min-height: 92px; }
.kpi-label { font-size: 11px; font-weight: 600; color: var(--m); display: flex; justify-content: space-between; align-items: center; }
.kpi-val { font-size: 22px; font-weight: 700; font-family: var(--mono); margin: 4px 0 2px; letter-spacing: -.5px; }
.kpi-sub { font-size: 11px; color: var(--m); }
.grid2 { display: grid; grid-template-columns: 2fr 1fr; gap: 12px; margin-bottom: 14px; }
.grid3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-bottom: 14px; }
.grid2 > .panel, .grid3 > .panel { margin-top: 0; margin-bottom: 0; }
.panel > .grid2:last-child, .panel > .grid3:last-child { margin-bottom: 0; }
.panel { padding: 14px; min-width: 0; margin-bottom: 14px; }
.panel-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; padding-bottom: 8px; border-bottom: 1px solid var(--l); }
.panel h3 { font-size: 13px; font-weight: 700; margin: 0; display: flex; align-items: center; gap: 6px; }
.trend-box { position: relative; height: 260px; width: 100%; }
.trend-box canvas { width: 100% !important; height: 100% !important; display: block; cursor: crosshair; }
.trend-legend { display: flex; gap: 12px; font-size: 11px; color: var(--m); align-items: center; }
.legend-dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 4px; }
.chart-tooltip { position: absolute; pointer-events: none; display: none; background: var(--p); border: 1px solid var(--l); border-radius: 7px; padding: 8px 10px; font-size: 11px; box-shadow: 0 4px 14px rgba(0,0,0,.12); z-index: 10; transform: translate(-50%, -110%); min-width: 140px; }
.chart-tooltip-title { font-weight: 600; color: var(--m); margin-bottom: 4px; border-bottom: 1px solid var(--l); padding-bottom: 3px; }
.chart-tooltip-row { display: flex; justify-content: space-between; gap: 8px; margin: 2px 0; }
.bars { display: flex; flex-direction: column; gap: 8px; }
.bar { display: grid; grid-template-columns: minmax(130px, 175px) 1fr auto; gap: 8px; align-items: center; font-size: 12px; }
.bn { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; display: flex; align-items: center; gap: 6px; }
.b-dot { width: 6px; height: 6px; border-radius: 50%; flex-shrink: 0; }
.track { height: 7px; background: var(--l); border-radius: 999px; overflow: hidden; min-width: 50px; }
.fill { height: 100%; border-radius: 999px; transition: width .2s; }
.num { text-align: right; color: var(--m); font-variant-numeric: tabular-nums; font-family: var(--mono); font-size: 11px; white-space: nowrap; display: inline-flex; align-items: center; justify-content: flex-end; }
.num .val { color: var(--t); font-weight: 600; text-align: right; min-width: 48px; display: inline-block; }
.num .pct { color: var(--m); font-weight: 500; font-size: 10.5px; text-align: right; display: inline-block; width: 44px; margin-left: 8px; flex-shrink: 0; }
.chips { display: flex; flex-wrap: wrap; gap: 5px; }
.chip { padding: 3px 7px; border: 1px solid var(--l); border-radius: 999px; background: var(--p); font-size: 11px; color: var(--m); }
.table-wrap { overflow: auto; max-height: 75vh; }
table { width: 100%; border-collapse: collapse; font-size: 12px; text-align: left; }
th, td { padding: 8px 10px; border-bottom: 1px solid var(--l); vertical-align: middle; }
th { color: var(--m); font-weight: 600; font-size: 11px; background: color-mix(in srgb, var(--p) 92%, var(--bg)); position: sticky; top: 0; z-index: 2; }
tbody tr:hover { background: color-mix(in srgb, var(--p) 90%, var(--a)); }
.url-cell { font-family: var(--mono); font-size: 11px; color: var(--a); max-width: 380px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.btn-sm { padding: 2px 7px; border: 1px solid var(--l); border-radius: 5px; background: var(--p); font-size: 11px; cursor: pointer; font-weight: 500; transition: all .15s; }
.btn-sm:hover { background: color-mix(in srgb, var(--p) 80%, var(--a)); border-color: var(--a); }
.btn-sm.ok { background: color-mix(in srgb, var(--g) 10%, var(--p)); color: var(--g); border-color: color-mix(in srgb, var(--g) 30%, transparent); }
.badge { padding: 2px 6px; border-radius: 4px; font-size: 10px; font-weight: 600; display: inline-block; }
.badge.pending { background: color-mix(in srgb, var(--w) 15%, var(--p)); color: var(--w); border: 1px solid color-mix(in srgb, var(--w) 30%, transparent); }
.badge.resolved { background: color-mix(in srgb, var(--g) 15%, var(--p)); color: var(--g); border: 1px solid color-mix(in srgb, var(--g) 30%, transparent); }
.footer { text-align: center; color: var(--m); font-size: 11.5px; padding: 24px 0 20px; border-top: 1px solid color-mix(in srgb, var(--l) 70%, transparent); margin-top: 12px; display: flex; flex-direction: column; gap: 6px; align-items: center; }
.footer-line { display: flex; align-items: center; justify-content: center; gap: 8px; flex-wrap: wrap; color: var(--m); font-weight: 400; }
.footer-line a { color: var(--m); text-decoration: none; transition: color .15s ease; font-weight: 400; }
.footer-line a:hover { color: var(--t); text-decoration: underline; text-underline-offset: 2px; }
.footer-sep { color: color-mix(in srgb, var(--m) 45%, transparent); user-select: none; }

/* 图表视图切换按钮组 */
.view-switch { display: inline-flex; background: var(--bg); border: 1px solid var(--l); border-radius: 6px; padding: 2px; gap: 2px; }
.view-switch button { border: 0; background: transparent; color: var(--m); font-size: 11px; padding: 2px 8px; border-radius: 4px; cursor: pointer; transition: all .15s ease; line-height: 1.4; font-weight: 500; }
.view-switch button:hover { color: var(--t); }
.view-switch button.active { background: var(--p); color: var(--a); font-weight: 600; box-shadow: var(--s); }

/* 环形占比图 (Donut Chart) */
.donut-wrap { display: grid; grid-template-columns: 160px 1fr; gap: 18px; align-items: center; padding: 6px 0; }
.donut-graphic { position: relative; width: 160px; height: 160px; margin: auto; }
.donut-svg { width: 100%; height: 100%; transform: rotate(-90deg); }
.donut-slice { transition: stroke-width .2s ease, opacity .2s ease; cursor: pointer; }
.donut-slice:hover { opacity: .85; }
.donut-center { position: absolute; top: 0; left: 0; right: 0; bottom: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; pointer-events: none; text-align: center; padding: 10px; }
.donut-center-val { font-size: 18px; font-weight: 700; font-family: var(--mono); color: var(--t); line-height: 1.1; }
.donut-center-lbl { font-size: 10.5px; color: var(--m); margin-top: 2px; max-width: 90px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.donut-legend { display: flex; flex-direction: column; gap: 0; max-height: 220px; overflow-y: auto; padding-right: 4px; }
.donut-item { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 11.5px; padding: 4px 6px; border-radius: 4px; transition: background .15s; cursor: pointer; }
.donut-item:hover { background: color-mix(in srgb, var(--p) 85%, var(--a)); }
.donut-item-left { display: flex; align-items: center; gap: 6px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.donut-item-right { display: inline-flex; align-items: center; gap: 6px; font-family: var(--mono); font-size: 11px; flex-shrink: 0; }
.donut-item-right .val { font-weight: 600; color: var(--t); }
.donut-item-right .pct { color: var(--m); min-width: 38px; text-align: right; }

/* 直方柱状分布图 (Histogram / Column Chart) */
.hist-wrap { padding: 8px 0 4px; }
.hist-cols { display: grid; grid-template-columns: repeat(5, 1fr); gap: 10px; align-items: end; height: 180px; }
.hist-col { display: flex; flex-direction: column; align-items: center; height: 100%; justify-content: flex-end; }
.hist-num { display: flex; flex-direction: column; align-items: center; margin-bottom: 6px; line-height: 1.15; }
.hist-val { font-size: 13px; font-weight: 700; font-family: var(--mono); color: var(--t); }
.hist-pct { font-size: 10.5px; color: var(--m); font-family: var(--mono); }
.hist-track { width: 100%; max-width: 48px; height: 100px; background: var(--l); border-radius: 6px 6px 2px 2px; display: flex; align-items: flex-end; overflow: hidden; }
.hist-fill { width: 100%; border-radius: 6px 6px 2px 2px; transition: height .3s cubic-bezier(.4, 0, .2, 1); }
.hist-label { font-size: 11px; font-weight: 600; color: var(--t); margin-top: 6px; display: flex; align-items: center; gap: 4px; white-space: nowrap; }
.hist-sub { font-size: 10px; color: var(--m); margin-top: 1px; white-space: nowrap; }

/* 数据明细表 (Ranked Table) */
.ranked-table-wrap { overflow-x: auto; border: 1px solid var(--l); border-radius: 6px; }
.ranked-table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
.ranked-table th { background: color-mix(in srgb, var(--p) 92%, var(--bg)); position: sticky; top: 0; z-index: 1; padding: 6px 8px; font-size: 11px; font-weight: 600; color: var(--m); border-bottom: 1px solid var(--l); }
.ranked-table td { padding: 5px 8px; border-bottom: 1px solid var(--l); vertical-align: middle; }
.ranked-table tr:hover td { background: color-mix(in srgb, var(--p) 90%, var(--a)); }
.rank-badge { display: inline-block; width: 18px; height: 18px; line-height: 18px; text-align: center; border-radius: 4px; font-size: 10px; font-weight: 700; background: var(--l); color: var(--m); font-family: var(--mono); }
.rank-badge.top1 { background: #fef08a; color: #854d0e; }
.rank-badge.top2 { background: #e2e8f0; color: #334155; }
.rank-badge.top3 { background: #fed7aa; color: #9a3412; }

/* Login Container */
.login-card-wrap { min-height: 80vh; display: flex; align-items: center; justify-content: center; padding: 20px; }
.login-card { background: var(--p); border: 1px solid var(--l); border-radius: 12px; box-shadow: 0 10px 25px rgba(0,0,0,.08); max-width: 440px; width: 100%; padding: 28px 24px; }
.login-header { text-align: center; margin-bottom: 24px; }
.login-logo { width: 48px; height: 48px; border-radius: 12px; margin: 0 auto 10px; display: block; border: 1px solid var(--l); }
.login-title { font-size: 18px; font-weight: 700; margin: 0 0 4px; }
.login-subtitle { font-size: 12px; color: var(--m); margin: 0; }
.login-form-group { margin-bottom: 16px; text-align: left; }
.login-form-group label { display: block; font-size: 12px; font-weight: 600; margin-bottom: 6px; }
.login-input { width: 100%; height: 38px; padding: 0 10px; border: 1px solid var(--l); border-radius: 7px; background: var(--p); font-size: 13px; font-family: var(--mono); }
.login-btn { width: 100%; height: 40px; background: var(--a); color: #fff; border: none; border-radius: 7px; font-size: 13px; font-weight: 600; cursor: pointer; transition: opacity .15s; margin-top: 8px; display: flex; align-items: center; justify-content: center; gap: 8px; }
.login-btn:hover { opacity: .9; }
.login-btn:disabled { opacity: .6; cursor: not-allowed; }
.login-notice { margin-top: 18px; font-size: 11px; color: var(--m); line-height: 1.5; border-top: 1px solid var(--l); padding-top: 12px; text-align: left; }
.alert-error { background: color-mix(in srgb, var(--r) 10%, var(--p)); border: 1px solid color-mix(in srgb, var(--r) 30%, transparent); color: var(--r); padding: 8px 12px; border-radius: 6px; font-size: 12px; margin-bottom: 14px; }

@media (max-width: 1240px) {
  .head { flex-wrap: wrap; padding: 6px 0; gap: 8px; }
  .tabs { order: 3; width: 100%; justify-content: flex-start; margin: 4px 0 0; overflow-x: auto; }
}
@media (max-width: 1100px) {
  .filters { grid-template-columns: repeat(3, 1fr); }
  .kpis { grid-template-columns: repeat(3, 1fr); }
}
@media (max-width: 760px) {
  .filters { grid-template-columns: 1fr 1fr; }
  .kpis { grid-template-columns: 1fr 1fr; }
  .grid2, .grid3 { grid-template-columns: 1fr; }
  .bar { grid-template-columns: minmax(90px, 120px) 1fr auto; gap: 6px; }
  .num .pct { width: 40px; margin-left: 6px; }
  .donut-wrap { grid-template-columns: 1fr; justify-items: center; }
  .hist-cols { gap: 4px; }
  .hist-track { max-width: 32px; }
  .hist-label { font-size: 9.5px; }
}
`;

export class DashboardApp {
  private container: HTMLElement;
  private token: string | null = null;
  private snapshot: AnalyticsSnapshot | null = null;
  private currentSlice: AnalyticsSlice | null = null;
  private sliceSnapshot: AnalyticsSnapshot | null = null;
  private sliceKey = '';
  private excludeMy = false;
  private currentFbStatus = 'pending';
  private currentFbSort: 'recent' | 'frequent' | 'oldest_pending' = 'recent';
  private currentFbErrorCode = '';
  private currentPage: PageId = 'overview';
  private routeListeners?: AbortController;
  private activePreset = '7';
  private layout = readLayout();
  private matrixMetric = 'success';
  private clientSort = 'requests';
  private fromDate = '';
  private toDate = '';
  private comparePeriods = true;
  private dauCompareMode: DauCompareMode = 'auto';
  private selectedIntegrationClient = '';
  private feedbackOffset = 0;
  private quarantineOffset = 0;
  private quarantineReason = '';
  private choice = {
    input: 'requested_type',
    output: 'export_format',
    environment: 'devices',
    webGeo: 'country',
    webGeoView: 'bar',
    requestGeo: 'country',
    dauGeo: 'country',
    failure: 'failure_code',
    classicTrend: 'bar',
    classicClients: 'bar',
    classicPlatforms: 'ring',
    classicCountry: 'bar',
    classicRegion: 'bar',
    classicExport: 'bar',
    classicClipboard: 'bar',
    classicDevice: 'ring',
    classicDauChannels: 'on',
  };

  constructor(container: HTMLElement) {
    this.container = container;
  }

  public async start(): Promise<void> {
    this.injectStyles();
    this.token = getAuthToken();

    if (!this.token) {
      this.renderLogin();
      return;
    }

    this.renderLoading('正在同步云端 Analytics 快照…');
    try {
      this.snapshot = await fetchSnapshot(this.token);
      this.renderDashboard();
    } catch (err) {
      if (err instanceof DashboardApiError && (err.status === 401 || err.status === 403)) {
        clearAuthToken();
        this.token = null;
        this.renderLogin('凭据已失效或无权访问，请重新登录。');
      } else {
        this.renderLogin(`连接云端失败：${(err as Error).message}`);
      }
    }
  }

  private injectStyles(): void {
    if (!document.getElementById('dashboard-injected-styles')) {
      const style = document.createElement('style');
      style.id = 'dashboard-injected-styles';
      style.textContent = journalTokens + DASHBOARD_CSS + theme + classicTheme;
      if (typeof window.matchMedia === 'function') {
        const dark = window.matchMedia('(prefers-color-scheme: dark)');
        const applyScheme = () => { document.documentElement.dataset.theme = dark.matches ? 'dark' : 'light'; };
        applyScheme();
        dark.addEventListener('change', applyScheme);
      }
      document.head.appendChild(style);
    }
  }

  private renderLoading(msg: string): void {
    this.container.innerHTML = `
      <div class="login-card-wrap">
        <div class="login-card" style="text-align:center">
          <img src="/logo-64.png?v=3.1.0" data-fallback-src="/favicon.svg?v=3.1.0" class="login-logo" alt="PlaylistOut">
          <div style="font-weight:700;font-size:15px;margin-bottom:8px">PlaylistOut Analytics</div>
          <div class="muted">${esc(msg)}</div>
        </div>
      </div>
    `;
    attachLogoFallback(this.container);
  }

  private renderLogin(errorMsg = ''): void {
    this.container.innerHTML = `
      <div class="login-card-wrap">
        <div class="login-card">
          <div class="login-header">
            <img src="/logo-64.png?v=3.1.0" data-fallback-src="/favicon.svg?v=3.1.0" class="login-logo" alt="PlaylistOut">
            <h2 class="login-title">PlaylistOut Maintainer</h2>
            <p class="login-subtitle">数据与审查控制台 · 身份认证</p>
          </div>
          ${errorMsg ? `<div class="alert-error">${esc(errorMsg)}</div>` : ''}
          <form id="loginForm">
            <div class="login-form-group">
              <label for="adminToken">管理员密码 (Password)</label>
              <input type="password" id="adminToken" class="login-input" placeholder="请输入管理员密码或口令" required autofocus autocomplete="current-password">
            </div>
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:14px">
              <input type="checkbox" id="rememberMe" ${isRemembered() ? 'checked' : ''} style="cursor:pointer">
              <label for="rememberMe" style="font-size:12px;color:var(--m);cursor:pointer;user-select:none">记住此设备（永久保持登录，除非主动退出）</label>
            </div>
            <button type="submit" id="loginSubmitBtn" class="login-btn">
              <span>🔐</span>
              <span id="loginBtnText">验证并进入控制台</span>
            </button>
          </form>
          <div class="login-notice">
            <strong>🔒 安全提示</strong><br>
            凭据直接与 Cloudflare Worker 进行常量时间安全校验（SHA-256 Digest），只保存在您本机的浏览器本地存储中，退出登录即可完全清除。
          </div>
        </div>
      </div>
    `;
    attachLogoFallback(this.container);

    const form = document.getElementById('loginForm') as HTMLFormElement;
    form.onsubmit = async (e) => {
      e.preventDefault();
      const input = document.getElementById('adminToken') as HTMLInputElement;
      const rememberCheckbox = document.getElementById('rememberMe') as HTMLInputElement;
      const submitBtn = document.getElementById('loginSubmitBtn') as HTMLButtonElement;
      const btnText = document.getElementById('loginBtnText') as HTMLSpanElement;

      const tokenValue = input.value.trim();
      if (!tokenValue) return;

      submitBtn.disabled = true;
      btnText.textContent = '验证中…';

      try {
        const ok = await verifyAuthToken(tokenValue);
        if (!ok) {
          submitBtn.disabled = false;
          btnText.textContent = '验证并进入控制台';
          this.renderLogin('口令错误，请重新输入。');
          return;
        }

        this.token = tokenValue;
        saveAuthToken(tokenValue, rememberCheckbox.checked);
        this.renderLoading('验证通过，正在加载最新快照…');
        this.snapshot = await fetchSnapshot(tokenValue);
        this.renderDashboard();
      } catch (err) {
        submitBtn.disabled = false;
        btnText.textContent = '验证并进入控制台';
        this.renderLogin(`验证异常：${(err as Error).message}`);
      }
    };
  }

  private renderDashboard(): void {
    if (!this.snapshot) return;

    this.container.innerHTML = `
      ${shellStart(this.layout)}


        ${this.layout === 'classic' ? classicOverview() : `
        <section class="page" id="page-overview" aria-labelledby="pageTitle">
          <div id="overviewSummary" class="summary-line"></div>
          <div id="overviewKpis" class="kpis"></div>
          <div class="grid2">
            ${panel('解析结果与失败率', '零线上方成功、下方失败 · 两侧同一计数尺度', '<div id="overviewTrend"></div>', { className: 'plot-panel' })}
            ${panel('需要关注', '可直接打开诊断或处理队列', '<div id="overviewAlerts" class="event-list"></div>')}
          </div>
          <div class="grid2">
            ${panel('平台 × 接入渠道', '成功率和请求量 · 点选一个组合查看失败原因', '<div id="resolveMatrix"></div>', {
              action: '<label class="muted">显示 <select id="matrixMetric" class="mini"><option value="success">成功率</option><option value="requests">请求数</option><option value="failures">失败数</option></select></label>',
            })}
            ${panel('平台变化', '按对整体变化的贡献排序', '<div id="platformMovers"></div>')}
          </div>
          <details class="panel" id="qualityDetails">
            <summary>数据健康检查 <span id="qualitySummary" class="muted"></span></summary>
            <div id="qualityChecks" class="plot-spaced"></div>
          </details>
        </section>


        `}
        ${this.layout === 'classic' ? classicUsage() : `
        <section class="page" id="page-usage" aria-labelledby="pageTitle">
          <div id="usageKpis" class="kpis"></div>
          <div class="grid2 equal">
            ${panel('音乐平台排行', '按解析请求计数', '<div id="usagePlatformBars" class="bars"></div>')}
            ${panel('提供了什么输入？', '请求对象类型与实际输入方式分别统计', '<div id="requestedTypeBars" class="bars"></div>', {
              action: '<div class="view-switch" data-choice="input"><button class="active" data-key="requested_type">请求对象</button><button data-key="input_type">输入方式</button></div>',
            })}
          </div>
          <div class="grid2 equal">
            ${panel('导出歌单规模', '仅包含记录了曲目数的导出动作', '<div id="exportSizePlot" class="viz-compact"></div>')}
            ${panel('导出与复制偏好', '格式按各自操作统计，可重复', '<div id="outputFormatBars" class="bars"></div>', {
              action: '<div class="view-switch" data-choice="output"><button class="active" data-key="export_format">文件格式</button><button data-key="clipboard_mode">复制模式</button></div>',
            })}
          </div>
          ${panel('跨平台迁移跳转', '仅记录唤起或交接动作，不代表对方已导入', '<div class="grid2 equal"><div><h4>跳转目的地</h4><div id="usageMigrationBars" class="bars"></div></div><div><h4>来源服务商</h4><div id="usageMigrationProviderBars" class="bars"></div></div></div>', { id: 'migrationPanel' })}
          ${panel('解析请求来自哪里？', '按有地域记录的解析请求计数，不是官网访客', '<div id="requestGeoBars" class="bars"></div>', {
            action: '<div class="view-switch" data-choice="requestGeo"><button class="active" data-key="country">国家 / 地区</button><button data-key="region">中国省级地区</button></div>',
          })}
        </section>

        `}
        <!-- 2. 待审歌单 (Feedback) -->
        <section class="page ${this.currentPage === 'feedback' ? 'active' : ''}" id="page-feedback">
          <div class="section">
            <div>
              <h2>${this.layout === 'classic' ? '待审歌单与失败排查 · Review & Feedback' : '上报队列'}</h2>
              <div class="muted">选择状态或错误分类。筛选日期按最近一次上报计算。</div>
            </div>
            <div class="list-tools">
              <div class="list-tools" aria-label="反馈状态">
                <button class="ghost fb-tab ${this.currentFbStatus === 'pending' ? 'active' : ''}" data-fb-status="pending">待处理 (<span id="fbCountPending">0</span>)</button>
                <button class="ghost fb-tab ${this.currentFbStatus === 'all' ? 'active' : ''}" data-fb-status="all">全部 (<span id="fbCountAll">0</span>)</button>
                <button class="ghost fb-tab ${this.currentFbStatus === 'resolved' ? 'active' : ''}" data-fb-status="resolved">已修复 (<span id="fbCountResolved">0</span>)</button>
                <button class="ghost fb-tab ${this.currentFbStatus === 'ignored' ? 'active' : ''}" data-fb-status="ignored">已忽略 (<span id="fbCountIgnored">0</span>)</button>
              </div>
              <div class="list-tools">
                <select id="feedbackSort" aria-label="反馈排序" class="ghost" style="padding:2px 8px;font-size:12px;border-radius:6px;cursor:pointer">
                  <option value="recent">最近上报</option>
                  <option value="frequent">上报最频繁</option>
                  <option value="oldest_pending">最早未处理</option>
                </select>
                <select id="feedbackErrorCode" aria-label="反馈错误分类" class="ghost" style="padding:2px 8px;font-size:12px;border-radius:6px;cursor:pointer">
                  <option value="">全部错误分类 (All Errors)</option>
                </select>
                <button id="reloadFeedbackBtn" class="ghost">刷新列表</button>
              </div>
            </div>
          </div>
          <div id="feedbackKpis" class="kpis"></div>
          <div id="feedbackPriority" class="list-tools plot-spaced"></div>
          <div class="panel">
            <div class="table-wrap mobile-records">
              <table>
                <thead>
                  <tr>
                    <th style="width:50px">ID</th>
                    <th style="width:100px">目标平台</th>
                    <th>歌单链接 (Playlist URL) · 支持一键测试复现</th>
                    <th style="width:140px">错误代码分类</th>
                    <th style="width:160px">上报地域 / 城市</th>
                    <th style="width:70px;text-align:center">上报频次</th>
                    <th style="width:140px">最近上报时间</th>
                    <th style="width:70px">处理状态</th>
                    <th style="width:140px;text-align:right">操作</th>
                  </tr>
                </thead>
                <tbody id="feedbackRows"></tbody>
              </table>
            </div>
            <div class="pager" id="feedbackPager"></div>
          </div>
        </section>


        ${this.layout === 'classic' ? classicWeb() : `
        <section class="page" id="page-web" aria-labelledby="pageTitle">
          <div id="webKpis" class="kpis"></div>
          ${panel('官网流量趋势', '页面浏览量与日去重访客 · 只计 Web 渠道', '<div id="websiteTrend"></div><p class="muted" id="webHourNote" hidden>小时访客数表示该小时首次计入当日的访客，不是小时独立访客或在线人数。</p>', { className: 'plot-panel' })}
          <div class="grid2 equal">
            ${panel('访问来源', '按访问事件，不按独立访客计数', '<p id="webReferrerScope" class="muted" hidden>该分布只按日期筛选，不与所选地区交叉统计。</p><div id="referrerBars" class="bars"></div>')}
            ${panel('访问环境', 'Web 请求和事件的环境分布，不等于访客人数', '<p id="webEnvironmentScope" class="muted" hidden>该分布只按日期筛选，不与所选地区交叉统计。</p><div id="webEnvironmentBars" class="bars"></div>', {
              action: '<div class="view-switch" data-choice="environment"><button class="active" data-key="devices">设备</button><button data-key="browsers">浏览器</button><button data-key="operatingSystems">系统</button></div>',
            })}
          </div>
          ${panel('访客地区', '仅计官网日去重访客 · 多日为累计访客人次', '<div id="webGeoBars" class="bars"></div>', {
            action: '<div class="view-switch" data-choice="webGeo"><button class="active" data-key="country">国家 / 地区</button><button data-key="region">中国省级地区</button></div><div class="view-switch" data-choice="webGeoView"><button class="active" data-key="bar">排行</button><button data-key="table">表格</button></div>',
          })}
        </section>


        `}
        ${this.layout === 'classic' ? classicReliability() : `
        <section class="page" id="page-reliability" aria-labelledby="pageTitle">
          <div id="reliabilityKpis" class="kpis"></div>
          <div class="grid2">
            ${panel('解析质量走势', '看失败次数和失败率是否在同一时间变化', '<div id="reliabilityTrend"></div>', { className: 'plot-panel' })}
            ${panel('解析失败诊断', '分类口径各自独立，不能相加', '<div id="failureBreakdownBars" class="bars"></div>', {
              action: '<div class="view-switch" data-choice="failure"><button class="active" data-key="failure_code">错误码</button><button data-key="failure_reason">原因</button><button data-key="failure_stage">阶段</button></div>',
            })}
          </div>
          <div class="grid2 equal">
            ${panel('解析耗时分布', '仅统计有耗时记录的解析请求 · 固定耗时区间', '<div id="latencyPlot" class="viz-compact"></div>')}
            ${panel('最先查哪些平台？', '按失败数排序，点击缩小诊断范围', '<div id="failurePlatforms"></div>')}
          </div>
          <details class="panel">
            <summary>调度路径与调用端点</summary>
            <div class="grid2 equal">
              <div><h4>服务商失败路径</h4><div id="providerBars" class="bars"></div></div>
              <div><h4>解析端点调用量（含成功）</h4><div id="endpointBars" class="bars"></div></div>
            </div>
          </details>
        </section>


        `}
        <section class="page" id="page-integrations" aria-labelledby="pageTitle">
          <div id="integrationKpis" class="kpis"></div>
          ${panel('接入客户端', '按渠道和客户端区分 · 点查看版本与宿主', `
            <div class="table-wrap mobile-records">
              <table aria-label="接入端解析表现">
                <thead><tr><th>客户端</th><th>渠道</th><th>解析请求</th><th>成功率</th><th>失败</th><th>对比上期</th><th>操作</th></tr></thead>
                <tbody id="integrationClientRows"></tbody>
              </table>
            </div>`, {
              action: '<label class="muted">排序 <select id="clientSort" class="mini"><option value="requests">解析量</option><option value="failures">失败量</option><option value="rate">成功率（低到高）</option></select></label>',
            })}
          ${panel('选中客户端的环境', '仅含实际记录到版本或宿主的事件，并非安装数', `
            <div id="clientDrilldownLabel" class="summary-line"></div>
            <div class="grid2 equal">
              <div><h4>版本</h4><div id="clientVersionBars" class="bars"></div></div>
              <div><h4>宿主系统</h4><div id="clientHostBars" class="bars"></div></div>
            </div>`, { id: 'clientDrilldownPanel', action: '<button type="button" id="diagnoseClient" class="mini">查看该端解析质量 →</button>' })}
          ${this.layout === 'classic' ? classicMigration() : ''}
          <button type="button" id="seeMigration" class="mini">查看跨平台跳转 →</button>
        </section>

        <!-- 6. 安全风控 (Security) -->
        <section class="page ${this.currentPage === 'security' ? 'active' : ''}" id="page-security">
          <div id="securityScope" class="scope-note" hidden></div>
          <div id="securityKpis" class="kpis"></div>
          <div class="grid2">
            ${panel('隔离事件趋势', '按 UTC 统计每个时间段的事件次数', '<div id="quarantinePlot" class="viz-compact"></div>')}
            ${panel('隔离原因', '按拦截事件计数', '<div id="quarantineSummary" class="bars"></div>', {
              action: '<label class="muted">原因 <select id="quarantineReason" class="mini" aria-label="隔离原因"></select></label>',
            })}
          </div>
          ${panel('429 限流端点', '端点和地域没有联合记录，地区筛选不作用于本图', '<div id="rateBars" class="bars"></div>')}
          ${panel('隔离记录', '来自当前快照；记录条数与拦截次数不是同一指标', `
            <div class="table-wrap mobile-records"><table aria-label="隔离取证记录">
              <thead><tr><th>发生时间 · UTC</th><th>原因</th><th>来源地区</th><th>客户端</th><th>目标平台或端点</th><th>次数</th><th>操作</th></tr></thead>
              <tbody id="quarantineRows"></tbody>
            </table></div>
            <div class="pager" id="quarantinePager"></div>`, {
              action: '<span class="muted" id="quarantineCountBadge"></span>',
            })}
        </section>

        <section class="page" id="page-dau" aria-labelledby="pageTitle">
          <div id="dauKpis" class="kpis"></div>
          ${panel('每日活跃趋势', 'Web、插件、CLI 按各自作用域每日去重，跨端不合并身份', '<div id="dauTrend"></div><div id="dauScopeBanner" class="muted plot-spaced"></div>', {
            action: '<label class="muted">基准 <select id="dauCompareSelect" class="mini" aria-label="活跃对比基准"></select></label><button class="mini" id="dauSemanticsBtn" type="button">统计口径</button>' +
              (this.layout === 'classic' ? '<div class="view-switch" data-choice="classicDauChannels"><button data-key="on">按渠道</button><button data-key="off">只看总量</button></div>' : ''),
          })}
          <div class="grid2 equal">
            ${panel('活跃渠道构成', '不是平台用户人数，API 不计入活跃', '<div id="dauComposition" class="bars"></div>')}
            ${panel('首次活跃小时', '首次计入当天活跃的小时，并非同时在线', '<div id="dauHourPlot" class="viz-compact"></div>')}
          </div>
          ${panel('各接入端活跃', '点查看接入端可联动趋势和地域', `
            <div class="table-wrap mobile-records"><table aria-label="各端活跃表现">
            <thead><tr><th>接入端</th><th>渠道</th><th id="dauColLabel">活跃人次</th><th id="dauCompareCol">前一期</th><th>占比</th><th>操作</th></tr></thead>
            <tbody id="dauClientRows"></tbody></table></div>`)}
          ${panel('活跃地区', '仅含已记录地区的活跃人次；多日相加，跨端不去重', '<div id="dauGeoBars" class="bars"></div>', {
            action: '<div class="view-switch" data-choice="dauGeo"><button class="active" data-key="country">国家 / 地区</button><button data-key="region">中国省级地区</button></div>',
          })}
          <dialog id="dauSemanticsModal" aria-labelledby="dauSemanticsTitle">
            <div class="modal-title"><h3 id="dauSemanticsTitle">如何解读活跃人次</h3><form method="dialog"><button class="mini">关闭</button></form></div>
            <ul>
              <li>Web 按 UTC 日去重访客；CLI 与插件按 UTC 日和接入作用域去重。跨天、跨端都不能认定为同一个人。</li>
              <li>同一用户可能先后被计入网页与插件，两端相加显示为“人次”。开放 API 没有相同口径，不计入。</li>
              <li>CLI 与插件可由约定的活跃事件或实际使用触发统计；未上报或统计上线前的活动不在其中。</li>
              <li>今日同期优先使用最后一个已完成的 UTC 小时作为比较点。按地区筛选时没有小时时序。</li>
              <li>首次活跃时段不是上线人数。多日平均只概括已完整记录的统计日。</li>
            </ul>
          </dialog>
        </section>

        <dialog id="forensicModal" aria-labelledby="forensicTitle">
          <div class="modal-title"><h3 id="forensicTitle">隔离取证明细</h3><form method="dialog"><button class="mini">关闭</button></form></div>
          <pre id="forensicContent" style="white-space:pre-wrap;overflow-wrap:anywhere;font:11px/1.6 var(--mono)"></pre>
        </dialog>

        <footer class="footer">
          <div class="footer-line">
            <a href="https://playlistout.lengxiqwq.com/" target="_blank" rel="noopener noreferrer">Playlist Out</a>
            <span class="footer-sep">·</span>
            <span>把你的歌单带走</span>
            <span class="footer-sep">·</span>
            <span>Paste. Parse. Export.</span>
          </div>
          <div class="footer-line">
            <span>Made with ❤️ by <a href="https://github.com/LengxiQwQ" target="_blank" rel="noopener noreferrer">LengxiQwQ</a></span>
            <span class="footer-sep">·</span>
            <a href="https://github.com/LengxiQwQ/playlistout" target="_blank" rel="noopener noreferrer">GitHub 仓库</a>
            <span class="footer-sep">·</span>
            <a href="https://github.com/LengxiQwQ/playlistout/blob/main/LICENSE" target="_blank" rel="noopener noreferrer">MIT License</a>
            <span class="footer-sep">·</span>
            <span>UI 设计参考 <a href="https://tabler.io" target="_blank" rel="noopener noreferrer">Tabler</a></span>
          </div>
        </footer>
      </main>
      </div>
      </div>
    `;

    attachLogoFallback(this.container);
    this.bindEvents();
    this.restoreRoute();
  }


  private bindEvents(): void {
    this.routeListeners?.abort();
    const { signal } = (this.routeListeners = new AbortController());
    window.addEventListener('hashchange', () => this.restoreRoute(), { signal });

    document.querySelectorAll<HTMLAnchorElement>('.tab[data-page]').forEach((link) => {
      link.onclick = (event) => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        const page = link.dataset.page || '';
        if (isPage(page)) this.switchPage(page);
      };
    });

    const nav = document.getElementById('navMenu') as HTMLButtonElement;
    nav.onclick = () => this.toggleNavigation(nav.getAttribute('aria-expanded') !== 'true');
    document.getElementById('navBackdrop')!.onclick = () => this.toggleNavigation(false);
    window.addEventListener('resize', () => {
      if (window.innerWidth > 760) this.toggleNavigation(false, false);
    }, { signal });
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      if (nav.getAttribute('aria-expanded') === 'true') this.toggleNavigation(false);
      this.container.querySelectorAll<HTMLDetailsElement>('.insights-popover[open]').forEach((menu) => {
        menu.open = false;
        menu.querySelector('summary')?.focus();
      });
    }, { signal });
    document.addEventListener('click', (event) => {
      this.container.querySelectorAll<HTMLDetailsElement>('.insights-popover[open]').forEach((menu) => {
        if (event.target instanceof Node && !menu.contains(event.target)) menu.open = false;
      });
    }, { signal });

    document.querySelectorAll<HTMLButtonElement>('[data-range]').forEach((btn) => {
      btn.onclick = () => {
        this.setPreset(btn.dataset.range || '7');
        this.closeMenu('dateMenu');
      };
    });
    document.getElementById('comparePeriods')!.onclick = () => {
      this.comparePeriods = !this.comparePeriods;
      this.applyFilters();
    };

    const dateMenu = document.getElementById('dateMenu') as HTMLDetailsElement;
    dateMenu.ontoggle = () => {
      if (dateMenu.open) this.setDateInputs(this.fromDate, this.toDate);
    };
    const single = document.getElementById('singleDateInput') as HTMLInputElement;
    single.onchange = () => {
      if (single.value && single.checkValidity()) {
        this.setDateInputs(single.value, single.value);
        this.markPreset('');
        this.applyFilters();
        this.closeMenu('dateMenu');
      }
    };
    document.getElementById('filterPrevDayBtn')!.onclick = () => this.stepDay(-1);
    document.getElementById('filterNextDayBtn')!.onclick = () => this.stepDay(1);
    document.getElementById('applyDateRangeBtn')!.onclick = () => {
      const from = document.getElementById('fromDateInput') as HTMLInputElement;
      const to = document.getElementById('toDateInput') as HTMLInputElement;
      const error = document.getElementById('dateError')!;
      error.hidden = true;
      if (!from.value || !to.value || !from.checkValidity() || !to.checkValidity() || from.value > to.value) {
        error.textContent = '请选择有效的开始日与结束日，开始不得晚于结束。';
        error.hidden = false;
        return;
      }
      this.setDateInputs(from.value, to.value);
      this.markPreset('');
      this.applyFilters();
      this.closeMenu('dateMenu');
    };
    this.bindDimensionControls();
    document.getElementById('finishFiltersBtn')!.onclick = () => this.closeMenu('dimensionMenu');
    document.getElementById('resetFiltersBtn')!.onclick = () => {
      this.clearDimensions();
      this.excludeMy = false;
      this.applyFilters();
    };
    const exclude = document.getElementById('switchExcludeMy') as HTMLInputElement;
    exclude.onchange = () => {
      this.excludeMy = exclude.checked;
      if (this.excludeMy && this.dimension('country').value === 'MY') {
        this.dimension('country').value = '';
        this.dimension('region').value = '';
      }
      this.applyFilters();
    };

    const refresh = document.getElementById('refreshCloudBtn') as HTMLButtonElement;
    refresh.onclick = async () => {
      if (!this.token || refresh.disabled) return;
      const token = this.token;
      refresh.disabled = true;
      refresh.textContent = '同步中…';
      this.notice('');
      try {
        const snapshot = await fetchSnapshot(token);
        if (this.token !== token) return;
        this.snapshot = snapshot;
        this.applyFilters();
        this.closeMenu('dataMenu');
      } catch (err) {
        if (this.token === token && !this.handleAuthError(err)) this.notice('刷新失败，仍显示上一次快照：' + (err as Error).message);
      } finally {
        refresh.disabled = false;
        refresh.textContent = '刷新云端数据';
      }
    };
    document.getElementById('logoutBtn')!.onclick = () => this.exitDashboard();

    document.querySelectorAll<HTMLButtonElement>('.fb-tab').forEach((btn) => {
      btn.onclick = () => {
        this.currentFbStatus = btn.dataset.fbStatus || 'pending';
        this.feedbackOffset = 0;
        this.renderFeedbackView();
      };
    });
    const fbSort = document.getElementById('feedbackSort') as HTMLSelectElement;
    fbSort.onchange = () => {
      this.currentFbSort = fbSort.value as typeof this.currentFbSort;
      this.feedbackOffset = 0;
      this.renderFeedbackView();
    };
    const fbErr = document.getElementById('feedbackErrorCode') as HTMLSelectElement;
    fbErr.onchange = () => {
      this.currentFbErrorCode = fbErr.value;
      this.feedbackOffset = 0;
      this.renderFeedbackView();
    };
    document.getElementById('reloadFeedbackBtn')!.onclick = () => refresh.click();
    const reason = document.getElementById('quarantineReason') as HTMLSelectElement;
    reason.onchange = () => {
      this.quarantineReason = reason.value;
      this.quarantineOffset = 0;
      this.renderSecurityView();
    };

    for (const id of ['forensicModal', 'dauSemanticsModal']) {
      const modal = document.getElementById(id) as HTMLDialogElement;
      modal.onclick = (event) => {
        if (event.target === modal) {
          const box = modal.getBoundingClientRect();
          if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) modal.close();
        }
      };
    }
    document.getElementById('dauSemanticsBtn')!.onclick = () =>
      (document.getElementById('dauSemanticsModal') as HTMLDialogElement).showModal();

    this.container.querySelectorAll<HTMLButtonElement>('[data-choice] button').forEach((btn) => {
      btn.onclick = () => {
        const group = btn.closest<HTMLElement>('[data-choice]')!;
        const key = group.dataset.choice as keyof typeof this.choice;
        if (btn.dataset.key) this.choice[key] = btn.dataset.key;
        this.syncChoice(key);
        this.renderActiveView();
        btn.focus({ preventScroll: true });
      };
    });
    const matrix = document.getElementById('matrixMetric') as HTMLSelectElement | null;
    if (matrix) {
      matrix.value = this.matrixMetric;
      matrix.onchange = () => { this.matrixMetric = matrix.value; this.renderMatrix(); };
    }
    const clientSort = document.getElementById('clientSort') as HTMLSelectElement;
    clientSort.value = this.clientSort;
    clientSort.onchange = () => { this.clientSort = clientSort.value; this.renderIntegrationsTab(); };
    document.getElementById('layoutToggle')!.onclick = () => {
      this.layout = this.layout === 'classic' ? 'notebook' : 'classic';
      saveLayout(this.layout);
      this.renderDashboard();
      document.getElementById('layoutToggle')?.focus({ preventScroll: true });
    };
    document.getElementById('seeMigration')!.onclick = () => {
      this.switchPage('usage');
      document.getElementById('migrationPanel')?.scrollIntoView({ block: 'start' });
    };

  }

  private toggleNavigation(open: boolean, restoreFocus = true): void {
    const shell = this.container.querySelector<HTMLElement>('.insights-shell');
    const body = this.container.querySelector<HTMLElement>('.insights-body');
    const menu = document.getElementById('navMenu');
    if (!shell || !body || !menu) return;
    const wasOpen = menu.getAttribute('aria-expanded') === 'true';
    shell.classList.toggle('nav-open', open);
    menu.setAttribute('aria-expanded', String(open));
    body.inert = open;
    if (open) shell.querySelector<HTMLElement>('.tab.active')?.focus();
    else if (wasOpen && restoreFocus) menu.focus();
  }

  private closeMenu(id: string): void {
    const menu = document.getElementById(id) as HTMLDetailsElement | null;
    if (menu?.open) {
      menu.open = false;
      menu.querySelector('summary')?.focus({ preventScroll: true });
    }
  }

  private notice(message: string, kind: 'error' | 'success' = 'error'): void {
    const error = document.getElementById('globalError');
    if (error) {
      error.textContent = message;
      error.className = message ? (kind === 'error' ? 'alert-error' : 'operation-success') : '';
    }
  }

  private exitDashboard(message = ''): void {
    this.routeListeners?.abort();
    clearAuthToken();
    this.token = null;
    this.snapshot = null;
    this.currentSlice = null;
    this.sliceSnapshot = null;
    this.renderLogin(message);
  }

  private handleAuthError(err: unknown): boolean {
    if (!(err instanceof DashboardApiError) || (err.status !== 401 && err.status !== 403)) return false;
    this.exitDashboard('登录已失效或无权限，请重新验证。');
    return true;
  }

  private dimension(dim: FilterDimension): HTMLSelectElement {
    return document.getElementById('filter' + dim[0].toUpperCase() + dim.slice(1)) as HTMLSelectElement;
  }

  private selectDimension(dim: FilterDimension, value: string): void {
    const select = this.dimension(dim);
    if (value && !Array.from(select.options).some((o) => o.value === value)) select.add(new Option(formatHumanLabel(value), value));
    select.value = value;
  }

  private clearDimensions(): void {
    for (const dim of DIMENSIONS) this.dimension(dim).value = '';
  }

  private bindDimensionControls(): void {
    for (const dim of DIMENSIONS) {
      const select = this.dimension(dim);
      select.onchange = () => {
        if (dim === 'channel') this.dimension('client').value = '';
        if (dim === 'country') {
          this.dimension('region').value = '';
          if (select.value === 'MY') this.excludeMy = false;
        }
        if (dim === 'region' && select.value) this.selectDimension('country', 'CN');
        this.applyFilters();
      };
    }
  }

  private restoreRoute(): void {
    const [key, raw] = window.location.hash.slice(1).split('?');
    const q = new URLSearchParams(raw || '');
    const validDate = (date: string | null): date is string =>
      Boolean(date && /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) && date <= this.isoDayOffset(0));
    const from = q.get('from');
    const to = q.get('to');
    const preset = q.get('preset');
    const hasDates = validDate(from) && validDate(to) && from <= to;
    if (hasDates) {
      this.setDateInputs(from, to);
      this.markPreset('');
    } else {
      this.setPreset(preset && ['7', '30', 'all', 'today', 'yesterday', 'daybefore', 'day3'].includes(preset) ? preset : '7', false);
    }
    this.comparePeriods = q.get('compare') !== '0';
    this.excludeMy = q.get('exclude_my') === '1';
    this.clearDimensions();
    for (const dim of DIMENSIONS) this.selectDimension(dim, q.get(dim) || '');
    if (this.dimension('country').value === 'MY') this.excludeMy = false;
    this.switchPage(isPage(key) ? key : 'overview', 'replace');
  }

  private writeRoute(mode: 'replace' | 'push'): void {
    const q = new URLSearchParams();
    const params = this.getFilterParams();
    if (this.activePreset !== '7' && this.activePreset) q.set('preset', this.activePreset);
    else if (!this.activePreset && params.from && params.to) {
      q.set('from', params.from);
      q.set('to', params.to);
    }
    for (const dim of DIMENSIONS) if (params[dim]) q.set(dim, params[dim]!);
    if (this.excludeMy) q.set('exclude_my', '1');
    if (!this.comparePeriods) q.set('compare', '0');
    const hash = '#' + this.currentPage + (q.size ? '?' + q.toString() : '');
    if (window.location.hash !== hash) history[mode === 'push' ? 'pushState' : 'replaceState'](null, '', hash);
  }

  private switchPage(page: PageId, mode: 'replace' | 'push' = 'push'): void {
    if (this.currentPage !== page) this.notice('');
    this.currentPage = page;
    this.toggleNavigation(false, false);
    const caps = PAGE_FILTER_CAPABILITIES[page];
    for (const dim of DIMENSIONS) {
      const field = this.container.querySelector<HTMLElement>(`.field[data-filter="${dim}"]`);
      if (field) field.hidden = !caps.supportedDimensions.includes(dim);
      if (!caps.supportedDimensions.includes(dim)) this.dimension(dim).value = '';
    }
    if (page === 'dau' && !['', 'web', 'cli', 'plugin'].includes(this.dimension('channel').value)) {
      this.dimension('channel').value = '';
      this.dimension('client').value = '';
    }
    const [title, question, group] = PAGES[page];
    document.title = `${title} · Playlist Out 洞察`;
    document.getElementById('pageTitle')!.textContent = title;
    document.getElementById('pageQuestion')!.textContent = question;
    document.getElementById('pageGroup')!.textContent = '洞察 / ' + group;
    document.getElementById('filterScopeNote')!.textContent = caps.scopeNote;
    document.getElementById('comparePeriods')!.hidden = !['overview', 'web', 'integrations', 'reliability'].includes(page);
    this.container.querySelectorAll<HTMLAnchorElement>('.tab').forEach((tab) => {
      const active = tab.dataset.page === page;
      tab.classList.toggle('active', active);
      if (active) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
    });
    this.container.querySelectorAll('.page').forEach((pg) => pg.classList.toggle('active', pg.id === 'page-' + page));
    this.applyFilters(mode);
    if (mode === 'push') window.scrollTo({ top: 0 });
  }

  private drillTo(page: PageId, params: FilterParams, date?: string): void {
    this.clearDimensions();
    for (const dim of DIMENSIONS) if (params[dim]) this.selectDimension(dim, params[dim]!);
    if (date) {
      this.setDateInputs(date, date);
      this.markPreset('');
    }
    this.switchPage(page);
  }

  private markPreset(name: string): void {
    this.activePreset = name;
    document.querySelectorAll('[data-range]').forEach((b) => {
      b.classList.toggle('active', (b as HTMLElement).dataset.range === name);
    });
  }

  private isoDayOffset(offset: number): string {
    const d = new Date();
    d.setUTCHours(0, 0, 0, 0);
    d.setUTCDate(d.getUTCDate() + offset);
    return d.toISOString().slice(0, 10);
  }

  private shiftDateStr(dateStr: string, offsetDays: number): string {
    if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return this.isoDayOffset(offsetDays);
    const [y, m, d] = dateStr.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    dt.setUTCDate(dt.getUTCDate() + offsetDays);
    return dt.toISOString().slice(0, 10);
  }

  private stepDay(offset: number): void {
    const f = this.fromDate;
    const t = this.toDate;
    const curSingle = (document.getElementById('singleDateInput') as HTMLInputElement)?.value || '';
    const range = this.currentSlice?.availableDateRange;
    let baseDate = '';
    if (curSingle) {
      baseDate = curSingle;
    } else if (f && t && f === t) {
      baseDate = f;
    } else if (offset > 0) {
      baseDate = f || range?.from || this.isoDayOffset(-1);
    } else {
      baseDate = t || range?.to || this.isoDayOffset(0);
    }
    let target = this.shiftDateStr(baseDate, offset);
    if (range?.from && target < range.from) target = range.from;
    const maxDay = this.isoDayOffset(0);
    if (target > maxDay) target = maxDay;
    this.setDateInputs(target, target);
    if (target === this.isoDayOffset(0)) this.markPreset('today');
    else if (target === this.isoDayOffset(-1)) this.markPreset('yesterday');
    else this.markPreset('');
    this.applyFilters();
  }

  private setDateInputs(from: string, to: string): void {
    this.fromDate = from;
    this.toDate = to;
    const f = document.getElementById('fromDateInput') as HTMLInputElement;
    const t = document.getElementById('toDateInput') as HTMLInputElement;
    const s = document.getElementById('singleDateInput') as HTMLInputElement;
    const max = this.isoDayOffset(0);

    if (f) { f.max = max; f.value = from || ''; }
    if (t) { t.max = max; t.value = to || ''; }
    if (s) { s.max = max; s.value = (from && from === to) ? from : ''; }
  }

  private setPreset(name: string, render = true): void {
    let to = this.isoDayOffset(0);
    let from = to;
    if (name === 'today') {
      from = to = this.isoDayOffset(0);
    } else if (name === 'yesterday') {
      from = to = this.isoDayOffset(-1);
    } else if (name === 'daybefore' || name === 'day3') {
      from = to = this.isoDayOffset(name === 'daybefore' ? -2 : -3);
    } else if (name === '7' || name === '30') {
      from = this.isoDayOffset(-Number(name));
      to = this.isoDayOffset(-1);
    } else if (name === 'all') {
      from = '';
      to = '';
    }

    this.setDateInputs(from, to);
    this.markPreset(name);
    if (render) this.applyFilters();
  }

  private getFilterParams(page = this.currentPage) {
    const f = this.fromDate;
    const t = this.toDate;
    const raw = {
      from: f,
      to: t,
      channel: (document.getElementById('filterChannel') as HTMLSelectElement)?.value || '',
      client: (document.getElementById('filterClient') as HTMLSelectElement)?.value || '',
      platform: (document.getElementById('filterPlatform') as HTMLSelectElement)?.value || '',
      country: (document.getElementById('filterCountry') as HTMLSelectElement)?.value || '',
      region: (document.getElementById('filterRegion') as HTMLSelectElement)?.value || '',
      exclude_my: this.excludeMy,
    };
    return resolvePageFilterParams(raw, page);
  }


  private applyFilters(mode: 'replace' | 'push' = 'replace'): void {
    if (!this.snapshot) return;
    const params = this.getFilterParams();
    const key = JSON.stringify(params);
    if (!this.currentSlice || this.sliceSnapshot !== this.snapshot || this.sliceKey !== key) {
      this.currentSlice = buildAnalyticsSlice(this.snapshot, params);
      this.sliceSnapshot = this.snapshot;
      this.sliceKey = key;
      this.feedbackOffset = 0;
      this.quarantineOffset = 0;
    }
    const slice = this.currentSlice;
    const state = snapshotStatus(this.snapshot.generatedAt, slice.dataQuality.latestDate);
    const badge = document.getElementById('snapshotBadge')!;
    badge.dataset.state = slice.dataQuality.status === 'error' ? 'error' : state;
    document.getElementById('snapshotLabel')!.textContent = badge.dataset.state === 'error' ? '数据待核对' :
      state === 'stale' ? '快照较旧' : state === 'unknown' ? '无快照日期' : '数据状态';
    const timestamp = this.snapshot.generatedAt ? new Date(this.snapshot.generatedAt) : null;
    document.getElementById('snapTime')!.textContent = timestamp && Number.isFinite(+timestamp)
      ? timestamp.toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : '—';
    document.getElementById('latestDate')!.textContent = slice.dataQuality.latestDate || '—';
    document.getElementById('comparePeriods')!.setAttribute('aria-pressed', String(this.comparePeriods));
    (document.getElementById('switchExcludeMy') as HTMLInputElement).checked = this.excludeMy;
    (document.getElementById('dateMenuBtn') as HTMLElement).classList.toggle('active', !['7', '30'].includes(this.activePreset));

    const auxRows = this.currentPage === 'feedback' ? this.snapshot.feedback || [] :
      this.currentPage === 'security' ? this.snapshot.quarantine || [] : [];
    const choicesFrom = (names: (string | null | undefined)[]) =>
      Array.from(new Set(names.filter((n): n is string => Boolean(n && n !== 'UNKNOWN')))).map((name) => ({ name, count: 0 }));
    const filters = slice.availableFilters;
    const fixedChannels = this.currentPage === 'dau' ? ['web', 'plugin', 'cli'] :
      ['web', 'cli', 'plugin', 'api', 'legacy_mixed', ...filters.channels.map((x) => x.name)];
    this.populateSelect('channel', choicesFrom(fixedChannels), params.channel);
    this.populateSelect('client', this.currentPage === 'dau' ? filters.dauClients : filters.clients, params.client);
    this.populateSelect('platform', choicesFrom(['netease', 'qqmusic', 'kugou', 'kuwo', 'qishui', 'migu',
      'spotify', 'applemusic', 'ytmusic', ...filters.platforms.map((x) => x.name), ...auxRows.map((x) => x.platform)]), params.platform);
    this.populateSelect('country', [...filters.countries, ...choicesFrom(auxRows.map((x) => x.country))], params.country);
    this.populateSelect('region', [...filters.regions, ...choicesFrom(auxRows.filter((x) => x.country === 'CN').map((x) => x.region))], params.region);
    this.dimension('region').disabled = Boolean(params.country && params.country !== 'CN');
    this.renderChips(params);
    this.updatePendingBadge();
    this.writeRoute(mode);
    this.renderActiveView();
  }

  private renderActiveView(): void {
    switch (this.currentPage) {
      case 'overview': this.renderOverviewTab(); break;
      case 'usage': this.renderUsageTab(); break;
      case 'web': this.renderWebTab(); break;
      case 'reliability': this.renderReliabilityTab(); break;
      case 'integrations': this.renderIntegrationsTab(); break;
      case 'feedback': this.renderFeedbackView(); break;
      case 'security': this.renderSecurityView(); break;
      case 'dau': this.renderDauTab(); break;
    }
  }

  private populateSelect(id: FilterDimension, items: CountItem[], currentVal = ''): void {
    const select = this.dimension(id);
    const names = Array.from(new Set(items.map((it) => it.name)));
    if (currentVal && !names.includes(currentVal)) names.push(currentVal);
    select.replaceChildren(new Option('全部', ''), ...names.map((value) => new Option(id === 'channel' ? channelLabel(value) : formatHumanLabel(value), value)));
    select.value = currentVal;
  }

  private renderChips(params: FilterParams): void {
    const slice = this.currentSlice!;
    const chips = document.getElementById('filterChips')!;
    const { from, to } = slice.filters;
    const utcToday = this.isoDayOffset(0);
    const items = [!from || !to ? '暂无日期 · UTC' : from === to ? from + ' · UTC' : from + ' 至 ' + to + ' · UTC'];
    if (this.activePreset === 'all') items.push('全部历史');
    if (to === utcToday) items.push('今日未结束');
    if (params.channel) items.push(channelLabel(params.channel));
    if (params.client) items.push(formatHumanLabel(params.client));
    if (params.platform) items.push(formatHumanLabel(params.platform));
    if (params.country) items.push(formatHumanLabel(params.country));
    if (params.region) items.push(formatHumanLabel(params.region));
    if (params.exclude_my) items.push('已排除马来西亚 · 部分维度为估算');
    chips.innerHTML = items.map((t) => `<span class="chip">${esc(t)}</span>`).join('');
    if (this.comparePeriods && ['overview', 'web', 'reliability', 'integrations'].includes(this.currentPage)) {
      const compare = document.createElement('span');
      compare.className = 'compare-note';
      compare.textContent = slice.comparison ?
        `对比 ${slice.comparison.from} 至 ${slice.comparison.to}` : '无可比完整上期';
      chips.append(compare);
    }
  }

  private syncChoice(key: keyof typeof this.choice): void {
    this.container.querySelectorAll<HTMLButtonElement>(`[data-choice="${key}"] button`).forEach((btn) => {
      const on = btn.dataset.key === this.choice[key];
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', String(on));
    });
  }

  private updatePendingBadge(): void {
    const pending = (this.snapshot?.feedback || []).filter((row) => row.status === 'pending' && (!this.excludeMy || row.country !== 'MY')).length;
    const badge = document.getElementById('navPendingBadge');
    if (badge) {
      badge.hidden = pending === 0;
      badge.textContent = fmt(pending);
    }
  }

  private renderBars(
    targetId: string,
    items: CountItem[],
    totalOverride?: number,
    colorOverride?: string,
    labelFormatter?: (name: string) => string,
    geoKind?: 'country' | 'region',
  ): void {
    const el = document.getElementById(targetId);
    if (!el) return;
    el.className = 'bars';
    if (!items || items.length === 0) {
      el.innerHTML = '<div style="color:var(--m);padding:8px 0;font-size:12px">暂无匹配数据</div>';
      return;
    }

    const total = totalOverride || items.reduce((acc, it) => acc + it.count, 0) || 1;
    const max = Math.max(1, ...items.map((item) => item.count));
    const html = items
      .map((it) => {
        const p = Math.min(100, Math.round((it.count / total) * 1000) / 10);
        const color = colorOverride || getBrandColor(it.name);
        const label = labelFormatter ? labelFormatter(it.name) : formatHumanLabel(it.name);
        return `
          <div class="bar">
            <div class="bn" title="${esc(label)}">
              ${geoKind ? '<span class="geo-name">' + geoMarker(it.name, geoKind) + '<span>' + esc(label) + '</span></span>' :
                '<span class="b-dot" aria-hidden="true" style="background:' + color + '"></span><span>' + esc(label) + '</span>'}
            </div>
            <div class="track"><div class="fill" style="width:${100 * it.count / max}%;background:${color}"></div></div>
            <div class="num"><span class="val">${fmt(it.count)}</span><span class="pct">${p}%</span></div>
          </div>
        `;
      })
      .join('');
    el.innerHTML = html;
  }

  private rankedTable(
    targetId: string,
    items: CountItem[],
    valLabel = '数量',
    labelFormatter?: (name: string) => string,
    geoKind?: 'country' | 'region',
  ): void {
    const el = document.getElementById(targetId);
    if (!el) return;
    el.className = '';
    const a = items || [];
    if (a.length === 0) {
      el.innerHTML = '<div style="color:var(--m);padding:14px 0;text-align:center;font-size:12px">暂无数据</div>';
      return;
    }
    const total = a.reduce((s, x) => s + Number(x.count || 0), 0) || 1;
    const max = Math.max(...a.map((x) => Number(x.count || 0)), 1);
    const rowsHtml = a
      .map((x, idx) => {
        const rank = idx + 1;
        const badgeCls = rank === 1 ? 'top1' : rank === 2 ? 'top2' : rank === 3 ? 'top3' : '';
        const c = geoKind ? 'var(--visit)' : getBrandColor(x.name);
        const lbl = labelFormatter ? labelFormatter(x.name) : formatHumanLabel(x.name);
        const count = Number(x.count || 0);
        const p = (count / total * 100).toFixed(1) + '%';
        const trackW = Math.max(2, Math.round((count / max) * 100));
        return `
          <tr>
            <td style="width:36px;text-align:center"><span class="rank-badge ${badgeCls}">#${rank}</span></td>
            <td><div style="display:flex;align-items:center;gap:6px">${geoKind ? '<span class="geo-name">' + geoMarker(x.name, geoKind) + '<strong>' + esc(lbl) + '</strong></span>' :
              '<span class="b-dot" aria-hidden="true" style="background:' + c + '"></span><strong>' + esc(lbl) + '</strong>'}</div></td>
            <td style="width:130px"><div style="display:flex;align-items:center;gap:6px"><div class="track" style="flex:1;height:6px"><div class="fill" style="width:${trackW}%;background:${c}"></div></div><span class="muted" style="font-size:10.5px;font-family:var(--mono);min-width:38px;text-align:right">${p}</span></div></td>
            <td style="width:90px;text-align:right;font-family:var(--mono);font-weight:700">${fmt(count)}</td>
          </tr>
        `;
      })
      .join('');
    el.innerHTML = `
      <div class="ranked-table-wrap"><table class="ranked-table">
        <thead><tr><th style="width:36px;text-align:center">#</th><th>${geoKind === 'country' ? '国家 / 地区' : geoKind === 'region' ? '中国省级地区' : '名称'}</th><th style="width:130px">占比分布</th><th style="width:90px;text-align:right">${esc(valLabel)}</th></tr></thead>
        <tbody>${rowsHtml}</tbody>
      </table></div>
    `;
  }



  private renderGeo(id: string, rows: CountItem[], kind: 'country' | 'region', mode = 'bar', unit = '次数', tone = 'var(--visit)'): void {
    const label = (name: string) => {
      const code = name.trim().toUpperCase();
      if (kind === 'region') return PROVINCE_NAMES[code] || (['UNKNOWN', ''].includes(code) ? '未记录省份' : name);
      return COUNTRY_META[code]?.name || (['UNKNOWN', ''].includes(code) ? '未记录国家或地区' : name);
    };
    if (mode === 'table') this.rankedTable(id, rows, unit, label, kind);
    else this.renderBars(id, rows, undefined, tone, label, kind);
  }

  private renderRing(id: string, data: CountItem[], label = (x: string) => formatHumanLabel(x)): void {
    const host = document.getElementById(id);
    if (!host) return;
    const rows = data.filter((x) => x.count > 0);
    const total = rows.reduce((n, x) => n + x.count, 0);
    if (!total) {
      host.innerHTML = '<div class="insights-empty">所选范围无记录</div>';
      return;
    }
    const head = rows.slice(0, 6);
    if (rows.length > 6) head.push({ name: '其他', count: rows.slice(6).reduce((n, x) => n + x.count, 0) });
    // Distinct channel/category colors keep adjacent sectors legible.
    const colors = ['var(--visit)', 'var(--volume)', 'var(--fail)', 'var(--plugin)', 'var(--active)', 'var(--chart-alt)', 'var(--l)'];
    let position = 0;
    const sectors = head.map((row, i) => {
      const from = position;
      position += row.count / total * 100;
      return `${colors[i]} ${from}% ${position}%`;
    });
    host.innerHTML = `<div class="ring-and-list">
      <div class="ring-chart" aria-hidden="true" style="background:conic-gradient(${sectors.join(',')})">
        <div class="ring-core">${fmt(total)}<br><small class="muted">合计</small></div>
      </div>
      <ul class="ring-legend" aria-label="各类别的数量和占比">${head.map((row, i) =>
        `<li><span class="geo-name"><i class="b-dot" aria-hidden="true" style="background:${colors[i]}"></i>${esc(row.name === '其他' ? row.name : label(row.name))}</span>
        <span class="muted">${fmt(row.count)} · ${pct(row.count / total * 100)}</span></li>`).join('')}</ul>
    </div>`;
  }

  private renderClassicBreakdown(id: string, data: CountItem[], choice: keyof typeof this.choice, label?: (x: string) => string): void {
    if (this.choice[choice] === 'ring') this.renderRing(id, data, label);
    else this.renderBars(id, data, undefined, 'var(--visit)', label);
    this.syncChoice(choice);
  }

  private metricCards(id: string, items: { label: string; value: string; note: string; delta?: string; tone?: string; spark?: (number | null)[] }[]): void {
    const node = document.getElementById(id)!;
    node.innerHTML = items.map((item) => {
      const samples = item.spark || [];
      const max = Math.max(1, ...samples.map((p) => p ?? 0));
      const spark = samples.length > 1 && samples.some((p) => p !== null && p > 0)
        ? `<svg class="mini-trend" viewBox="0 0 64 18" aria-hidden="true"><polyline fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" points="${samples.map((p, i) => p === null ? '' : `${i / (samples.length - 1) * 64},${17 - 15 * p / max}`).join(' ')}"/></svg>` : '';
      return `<div class="card kpi-card">
        <div class="kpi-label">${esc(item.label)}</div>
        <div class="kpi-val">${esc(item.value)}</div>
        <div class="kpi-caption"><span class="kpi-sub">${esc(item.note)}</span>${spark}</div>
        ${item.delta ? `<span class="metric-note ${item.tone || ''}">${esc(item.delta)}</span>` : ''}
      </div>`;
    }).join('');
  }

  private renderOverviewTab(): void {
    const slice = this.currentSlice!;
    const o = slice.overview;
    const completeComparison = this.comparePeriods ? slice.comparison : undefined;
    const prev = completeComparison ? slice.previousOverview : undefined;
    const current = slice.timeseries;
    const success = o.playlist_success + o.user_success;
    const successRate = o.resolve_request && success <= o.resolve_request ? pct(o.success_rate) : '—';
    const validRequests = (r: Record<string, string | number>) => 'resolve_request' in r;
    const delta = (now: number, before?: number) => !prev || before === undefined ? '' : countDelta(now, before);
    const rateChange = prev?.resolve_request && successRate !== '—' ? rateDelta(o.success_rate, prev.success_rate) : '';
    const classic = this.layout === 'classic';
    this.metricCards('overviewKpis', [
      { label: '解析请求', value: fmt(o.resolve_request), note: '全端请求次数', delta: delta(o.resolve_request, prev?.resolve_request),
        spark: current.slice(-16).map((r) => validRequests(r) ? Number(r.resolve_request) : null) },
      { label: '解析成功率', value: successRate, note: fmt(o.resolve_failure) + ' 次失败', delta: rateChange,
        tone: o.success_rate >= (prev?.success_rate ?? 0) ? 'best' : 'risk' },
      ...(!classic ? [{ label: '处理曲目', value: fmt(o.tracks_processed), note: '成功解析的曲目累计', delta: delta(o.tracks_processed, prev?.tracks_processed) }] : []),
      { label: '导出与复制', value: fmt(o.export + o.clipboard),
        note: `${fmt(o.export)} 导出 · ${fmt(o.clipboard)} 复制`,
        delta: delta(o.export + o.clipboard, prev ? prev.export + prev.clipboard : undefined),
        spark: current.slice(-16).map((r) => Number(r.export || 0) + Number(r.clipboard || 0)) },
      ...(classic ? [
        { label: slice.filters.from === slice.filters.to ? '官网独立访客' : '官网访客人次', value: fmt(o.visitor_unique), note: 'PV ' + fmt(o.page_view) + ' · 按日去重' },
        { label: '反馈待处理', value: fmt(o.pending_feedback), note: '全部日期当前积压' },
        { label: '429 限流', value: fmt(o.rate_limited), note: '所选日期的拦截次数' },
      ] : []),
    ]);

    const withFailures = slice.resolveMatrix
      .filter((row) => row.requests >= LOW_SAMPLE && row.failures > 0)
      .sort((a, b) => (prev ? (b.failures - (b.previous?.failures || 0)) - (a.failures - (a.previous?.failures || 0)) : 0)
        || b.failures - a.failures);
    const top = withFailures[0];
    const increase = top ? top.failures - (top.previous?.failures || 0) : 0;
    const summary = document.getElementById('overviewSummary')!;
    if (!o.resolve_request) {
      summary.textContent = '所选时段没有已记录的解析请求。可换一个日期范围查看。';
    } else {
      summary.innerHTML = `所选时段共解析 <strong>${fmt(o.resolve_request)}</strong> 次，成功率 <strong>${successRate}</strong>。` +
        (prev && top && increase > 0 ? ` 失败增量最多的是 <strong>${esc(formatHumanLabel(top.category))} · ${esc(formatHumanLabel(top.channel))}</strong>（+${fmt(increase)} 次）。` : '');
    }
    this.renderResolvePlot('overviewTrend', true);

    const tasks: { title: string; detail: string; tone: string; go: () => void }[] = [];
    if (top && (!prev || increase > 0)) {
      tasks.push({
        title: formatHumanLabel(top.category) + ' · ' + formatHumanLabel(top.channel),
        detail: `${fmt(top.failures)} 次失败 / ${fmt(top.requests)} 次请求${prev && increase > 0 ? '，比上期多 ' + fmt(increase) + ' 次' : ''}`,
        tone: 'risk', go: () => this.drillTo('reliability', { platform: top.category, channel: top.channel }),
      });
    }
    if (o.pending_feedback > 0) tasks.push({
      title: fmt(o.pending_feedback) + ' 条反馈待处理', detail: '当前积压，不受总览日期限制', tone: 'warn',
      go: () => {
        this.currentFbStatus = 'pending';
        this.currentFbErrorCode = '';
        this.setPreset('all', false);
        this.drillTo('feedback', {});
      },
    });
    if (o.rate_limited > 0) tasks.push({
      title: fmt(o.rate_limited) + ' 次 429 限流', detail: '打开限流与隔离查看端点；不代表全是异常流量', tone: 'normal',
      go: () => this.drillTo('security', {}),
    });
    const stale = snapshotStatus(slice.generatedAt, slice.dataQuality.latestDate);
    if (stale === 'stale') tasks.push({
      title: '当前快照较旧', detail: '查看统计日或手动刷新快照', tone: 'warn', go: () => {
        const menu = document.getElementById('dataMenu') as HTMLDetailsElement;
        menu.open = true;
        menu.querySelector('summary')?.focus();
        menu.scrollIntoView({ block: 'start' });
      },
    });
    if (slice.dataQuality.status === 'error') tasks.push({
      title: '统计口径需要核对', detail: '核心计数或数据完整性检查未通过', tone: 'risk', go: () => {
        const quality = document.getElementById('qualityDetails') as HTMLDetailsElement;
        quality.open = true;
        quality.querySelector('summary')?.focus();
        quality.scrollIntoView({ block: 'start' });
      },
    });
    const alerts = document.getElementById('overviewAlerts')!;
    alerts.innerHTML = tasks.length ? tasks.map((task) => `<button type="button" class="signal" data-tone="${task.tone}">
      <i aria-hidden="true"></i><span><strong>${esc(task.title)}</strong><small>${esc(task.detail)}</small></span><span class="signal-arrow" aria-hidden="true">↗</span>
    </button>`).join('') : `<div class="insights-empty">${current.length ? '暂无需要处理的事项' : '当前范围无统计，暂无可判断的异常'}</div>`;
    alerts.querySelectorAll<HTMLButtonElement>('button').forEach((button, i) => {
      button.onclick = (event) => { event.stopPropagation(); tasks[i].go(); };
    });

    if (classic) {
      this.renderClassicBreakdown('classicPlatforms', slice.distributions.platforms, 'classicPlatforms');
      this.renderClassicBreakdown('classicClients', slice.distributions.clients, 'classicClients');
      this.renderGeo('classicCountry', slice.requestGeo.countries, 'country', this.choice.classicCountry, '解析请求');
      this.renderGeo('classicRegion', slice.requestGeo.regions, 'region', this.choice.classicRegion, '解析请求', 'var(--usage)');
      for (const key of ['classicTrend', 'classicCountry', 'classicRegion'] as const) this.syncChoice(key);
    } else {
      this.renderMatrix();
      this.renderMovers();
    }
    const qualityLabels: Record<string, string> = {
      resolve_invariant: '解析请求与终态合计', export_breakdown: '导出量与格式合计',
      clipboard_breakdown: '复制量与模式合计', forbidden_rollups: '原始汇总键检查',
    };
    const checks = slice.dataQuality.checks;
    document.getElementById('qualitySummary')!.textContent = current.length || slice.dataQuality.status === 'error'
      ? `· ${checks.filter((x) => x.ok && !x.skipped).length} 项通过 · ${checks.filter((x) => !x.ok && !x.skipped).length} 项待核对 · ${checks.filter((x) => x.skipped).length} 项跳过`
      : '· 当前无统计';
    document.getElementById('qualityChecks')!.innerHTML = checks.map((item) =>
      `<p class="muted"><strong>${esc(qualityLabels[item.id] || item.id)}</strong> · ${item.skipped ? '当前筛选下不检查' : item.ok ? '计数一致' :
        '预期 ' + fmt(item.expected) + '，记录 ' + fmt(item.actual)}</p>`).join('');
  }

  private renderResolvePlot(id: string, drill = false): void {
    const slice = this.currentSlice!;
    const points = trendPoints(slice, 'resolve', this.comparePeriods);
    renderPlot(document.getElementById(id)!, points, {
      label: '解析结果：零线上方成功、下方失败', primary: '成功（向上）', secondary: '失败（向下）',
      diverging: true, quality: true, lines: this.layout === 'classic' && this.choice.classicTrend === 'line', color: 'usage',
      previous: points.some((p) => p.previous != null) ? '上期请求' : undefined,
      onDay: drill ? (date) => this.drillTo('reliability', {}, date) : undefined,
    });
  }

  private renderMatrix(): void {
    const slice = this.currentSlice!;
    const known = ['web', 'cli', 'plugin', 'api'];
    const others = Array.from(new Set(slice.resolveMatrix
      .filter((row) => row.requests > 0 && !known.includes(row.channel))
      .map((row) => row.channel)));
    const channels = [...known, ...others];
    const platforms = platformMovers(slice.resolveMatrix).filter((p) => p.requests > 0)
      .sort((a, b) => b.requests - a.requests);
    const cells = new Map(slice.resolveMatrix.map((row) => [JSON.stringify([row.category, row.channel]), row]));
    const select = document.getElementById('matrixMetric') as HTMLSelectElement | null;
    const target = document.getElementById('resolveMatrix');
    if (!select || !target) return;
    if (!platforms.length) {
      target.innerHTML = '<div class="insights-empty">没有可对比的平台请求</div>';
      return;
    }
    target.innerHTML = `<table class="matrix">
      <caption>色块按成功率分段（98% / 93%）；少于 ${LOW_SAMPLE} 次不着色，“—”表示无请求。</caption>
      <thead><tr><th scope="col">音乐平台</th>${channels.map((c) => `<th scope="col">${esc(channelLabel(c))}</th>`).join('')}</tr></thead>
      <tbody>${platforms.map((p) => `<tr><th scope="row">${esc(formatHumanLabel(p.category))}</th>${channels.map((channel) => {
        const entry = cells.get(JSON.stringify([p.category, channel]));
        const desc = describeCell(entry);
        const label = channelLabel(channel);
        if (!entry?.requests) return `<td data-label="${esc(label)}"><span class="cell absent">—</span></td>`;
        const value = select.value === 'requests' ? fmt(entry.requests) : select.value === 'failures' ? fmt(entry.failures) : desc.label;
        const note = select.value === 'requests' ? desc.label : fmt(entry.requests) + ' 次';
        const title = `${formatHumanLabel(p.category)} · ${label}：${fmt(entry.requests)} 请求 / ${fmt(entry.success)} 成功 / ${fmt(entry.failures)} 失败` +
          (entry.requests < LOW_SAMPLE ? ' · 低样本' : '') +
          (this.comparePeriods && slice.comparison ? ` · 上期 ${fmt(entry.previous?.requests)} 请求` : '');
        return `<td data-label="${esc(label)}"><button type="button" class="cell ${desc.kind}" title="${esc(title)}"
          aria-label="${esc(title)}，查看解析质量" data-platform="${esc(p.category)}" data-channel="${esc(channel)}">
          <strong>${value}</strong><small>${note}</small></button></td>`;
      }).join('')}</tr>`).join('')}</tbody>
    </table>`;
    target.querySelectorAll<HTMLButtonElement>('button').forEach((btn) => {
      btn.onclick = () => this.drillTo('reliability', { platform: btn.dataset.platform, channel: btn.dataset.channel });
    });
  }

  private renderMovers(): void {
    const slice = this.currentSlice!;
    const canCompare = Boolean(this.comparePeriods && slice.comparison);
    const rows = platformMovers(slice.resolveMatrix)
      .filter((p) => canCompare ? p.delta !== 0 : p.failures > 0)
      .sort((a, b) => (canCompare ? Math.abs(b.delta) - Math.abs(a.delta) : b.failures - a.failures))
      .slice(0, 6);
    const host = document.getElementById('platformMovers')!;
    if (!rows.length) {
      host.innerHTML = `<div class="insights-empty">${canCompare ? '未出现平台请求量变化' : '无可比上期或没有失败记录'}</div>`;
      return;
    }
    const max = Math.max(1, ...rows.map((p) => canCompare ? Math.abs(p.delta) : p.failures));
    host.innerHTML = `<p class="muted">${canCompare ? '解析请求相对上期的增减' : '没有可比上期时，显示当前失败次数。'}</p>` +
      rows.map((p) => {
        const count = canCompare ? p.delta : p.failures;
        return `<div class="mover" data-drop="${canCompare && count < 0}">
          <button type="button" class="rank-action" data-mover="${esc(p.category)}">${esc(formatHumanLabel(p.category))}</button>
          <strong>${count > 0 && canCompare ? '+' : ''}${fmt(count)}</strong>
          <div class="track" aria-hidden="true"><div class="fill" style="width:${100 * Math.abs(count) / max}%"></div></div>
        </div>`;
      }).join('');
    host.querySelectorAll<HTMLButtonElement>('[data-mover]').forEach((btn) => {
      btn.onclick = () => this.drillTo(canCompare ? 'usage' : 'reliability', { platform: btn.dataset.mover });
    });
  }


  private renderWebTab(): void {
    const slice = this.currentSlice!;
    const { page_view: pv, visitor_unique: uv } = slice.overview;
    const classic = this.layout === 'classic';
    const single = slice.filters.from === slice.filters.to;
    const base = this.comparePeriods && slice.comparison ? slice.previousWebOverview : undefined;
    const baseHasCoverage = base && Boolean(slice.previousWebTimeseries?.length);
    this.metricCards('webKpis', [
      { label: '页面浏览量 (PV)', value: fmt(pv), note: '官网页面被浏览的次数', delta: baseHasCoverage ? countDelta(pv, base.page_view) : '' },
      { label: single ? '当日独立访客 (UV)' : '官网访客人次', value: fmt(uv), note: single ? '当日 Web 去重' : '按日去重后相加，跨日可能重复',
        delta: baseHasCoverage ? countDelta(uv, base.visitor_unique) : '' },
      { label: '平均浏览页数', value: uv > 0 ? (pv / uv).toFixed(2) : '—', note: single ? '页面浏览量 ÷ 当日访客' : '页面浏览量 ÷ 访客人次' },
      ...(classic ? [
        { label: '访问来源类型', value: fmt(slice.webReferrers.length), note: '来源事件分类' },
        { label: '国家 / 地区', value: fmt(slice.webGeo.countries.length), note: '记录到的国家及地区' },
        { label: '中国省级地区', value: fmt(slice.webGeo.regions.length), note: '记录到的省级地区' },
      ] : []),
    ]);
    const points = trendPoints(slice, 'web', Boolean(baseHasCoverage));
    document.getElementById('webHourNote')!.hidden = !single || !slice.webHourlyTimeseries?.length;
    renderPlot(document.getElementById('websiteTrend')!, points, {
      label: '官网访问与日去重访客', primary: '页面浏览量 (PV)', secondary: single ? '访客 (UV)' : '日去重访客',
      previous: points.some((p) => p.previous != null) ? '上期访客' : undefined,
      lines: classic, color: 'visit',
    });
    const isRegion = this.choice.webGeo === 'region' || Boolean(slice.filters.region);
    const noProvince = Boolean(slice.filters.country && slice.filters.country !== 'CN');
    const geography = this.container.querySelector<HTMLButtonElement>('[data-choice="webGeo"] button[data-key="region"]');
    if (geography) geography.disabled = noProvince;
    this.choice.webGeo = isRegion && !noProvince ? 'region' : 'country';
    const kind = this.choice.webGeo === 'region' ? 'region' : 'country';
    this.renderGeo('webGeoBars', kind === 'region' ? slice.webGeo.regions : slice.webGeo.countries, kind,
      this.choice.webGeoView, single ? '当日访客 (UV)' : '访客人次');

    const environment = slice.webEnvironment!;
    if (classic) {
      this.renderClassicBreakdown('webEnvironmentBars', environment.devices, 'classicDevice', formatDeviceLabel);
      this.renderBars('classicBrowser', environment.browsers, undefined, 'var(--visit)', formatBrowserLabel);
      this.renderBars('classicOs', environment.operatingSystems, undefined, 'var(--usage)', formatOsLabel);
    } else {
      const mode = this.choice.environment;
      if (mode === 'devices') this.renderComposition('webEnvironmentBars', environment.devices, '事件', formatDeviceLabel);
      else this.renderBars('webEnvironmentBars', mode === 'browsers' ? environment.browsers : environment.operatingSystems,
        undefined, mode === 'browsers' ? 'var(--visit)' : 'var(--active)', mode === 'browsers' ? formatBrowserLabel : formatOsLabel);
    }
    this.renderBars('referrerBars', slice.webReferrers, undefined, 'var(--visit)', formatReferrerLabel);
    document.getElementById('webReferrerScope')!.hidden = !(slice.filters.country || slice.filters.region);
    document.getElementById('webEnvironmentScope')!.hidden = !(slice.filters.country || slice.filters.region);
    for (const key of ['webGeo', 'webGeoView', 'environment'] as const) this.syncChoice(key);
  }

  private renderUsageTab(): void {
    const slice = this.currentSlice!;
    const o = slice.overview;
    const b = slice.breakdowns;
    const classic = this.layout === 'classic';
    this.metricCards('usageKpis', [
      ...(classic ? [{ label: '解析请求总量', value: fmt(o.resolve_request), note: '按解析请求计数' }] : []),
      { label: '导出文件', value: fmt(o.export), note: '记录到的导出操作' },
      { label: '快捷复制', value: fmt(o.clipboard), note: '记录到的复制操作' },
      { label: '处理曲目', value: fmt(o.tracks_processed), note: '不做歌曲去重' },
      { label: '迁移跳转', value: fmt(o.migration_handoff), note: '交接或唤起次数' },
      ...(classic ? [{ label: '有记录的导出格式', value: fmt((b.export_format || []).length), note: '导出文件的格式种类' }] : []),
    ]);
    this.renderBars('usagePlatformBars', slice.distributions.platforms, undefined, 'var(--usage)');
    this.renderBars('requestedTypeBars', b[this.choice.input] || [], undefined, 'var(--visit)');
    if (classic) {
      this.renderClassicBreakdown('classicExport', b.export_format || [], 'classicExport');
      this.renderClassicBreakdown('classicClipboard', b.clipboard_mode || [], 'classicClipboard');
    } else {
      this.renderBars('outputFormatBars', b[this.choice.output] || [], undefined, 'var(--usage)');
      this.renderBars('usageMigrationProviderBars', b.migration_provider || [], undefined, 'var(--visit)');
    }
    this.renderBars('usageMigrationBars', b.migration_destination || [], undefined, 'var(--active)');
    const kind = this.choice.requestGeo === 'region' ? 'region' : 'country';
    this.renderGeo('requestGeoBars', kind === 'country' ? slice.requestGeo.countries : slice.requestGeo.regions, kind,
      'bar', '解析请求', 'var(--usage)');
    const sizes = b.export_playlist_size || [];
    renderPlot(document.getElementById('exportSizePlot')!, sizes.length ?
      columnsForBuckets(['1-50', '51-200', '201-500', '501-1000', '1000+'], sizes) : [],
      { label: '导出曲目数分布', primary: '导出次数', color: 'usage' });
    for (const key of ['input', 'output', 'requestGeo'] as const) this.syncChoice(key);
  }

  private renderReliabilityTab(): void {
    const slice = this.currentSlice!;
    const o = slice.overview;
    const b = slice.breakdowns;
    const latency = b.latency_bucket || [];
    const classic = this.layout === 'classic';
    const measured = latency.reduce((total, r) => total + r.count, 0);
    const slow = countNamed(latency, '3-5s') + countNamed(latency, '5s+');
    const previous = this.comparePeriods && slice.comparison ? slice.previousOverview : undefined;
    this.metricCards('reliabilityKpis', [
      ...(classic ? [{ label: '解析请求总量', value: fmt(o.resolve_request), note: '所有匹配渠道' }] : []),
      { label: '解析失败', value: fmt(o.resolve_failure), note: fmt(o.resolve_request) + ' 次请求',
        delta: previous ? countDelta(o.resolve_failure, previous.resolve_failure) : '' },
      { label: '解析成功率', value: o.resolve_request && o.playlist_success + o.user_success <= o.resolve_request ? pct(o.success_rate) : '—',
        note: fmt(o.playlist_success + o.user_success) + ' 次成功',
        delta: previous?.resolve_request && o.resolve_request ? rateDelta(o.success_rate, previous.success_rate) : '' },
      { label: '耗时 ≥3 秒的比例', value: measured ? pct(100 * slow / measured) : '—', note: `${fmt(slow)} 次慢请求 / ${fmt(measured)} 条耗时样本` },
      ...(classic ? [
        { label: '最常见错误码', value: b.failure_code?.[0] ? formatHumanLabel(b.failure_code[0].name) : '—',
          note: '按失败原因分类的记录' },
        { label: '429 限流', value: fmt(o.rate_limited), note: '不等于失败请求量' },
      ] : []),
    ]);
    if (classic) {
      this.renderBars('failureBreakdownBars', b.failure_code || [], undefined, 'var(--fail)');
      this.renderBars('classicStage', b.failure_stage || [], undefined, 'var(--security)');
      this.renderBars('classicReason', b.failure_reason || [], undefined, 'var(--fail)');
    } else {
      this.renderResolvePlot('reliabilityTrend');
      this.renderBars('failureBreakdownBars', b[this.choice.failure] || [], undefined, 'var(--fail)');
    }
    this.renderBars('providerBars', b.provider_failure_path || [], undefined, 'var(--volume)');
    this.renderBars('endpointBars', b.endpoint || [], undefined, 'var(--volume)');
    this.syncChoice('failure');
    renderPlot(document.getElementById('latencyPlot')!, measured ? columnsForBuckets(LATENCY_BUCKET_ORDER, latency) : [],
      { label: '解析耗时区间', primary: '请求样本', color: 'security', formatAxis: (x) => x.replace('500-1000ms', '0.5–1s') });
    const platforms = platformMovers(slice.resolveMatrix).filter((x) => x.failures).sort((x, y) => y.failures - x.failures);
    const target = document.getElementById('failurePlatforms');
    if (!target) return;
    target.innerHTML = platforms.length ? platforms.map((p) =>
      `<button type="button" class="signal" data-tone="risk" data-platform="${esc(p.category)}"><i aria-hidden="true"></i>
      <span><strong>${esc(formatHumanLabel(p.category))}</strong><small>${fmt(p.failures)} 次失败 / ${fmt(p.requests)} 次请求</small></span>
      <span class="signal-arrow" aria-hidden="true">↗</span></button>`).join('') : '<div class="insights-empty">所选范围没有解析失败</div>';
    target.className = 'event-list';
    target.querySelectorAll<HTMLButtonElement>('button').forEach((btn) => {
      btn.onclick = () => {
        this.selectDimension('platform', btn.dataset.platform || '');
        this.applyFilters();
      };
    });
  }

  private renderIntegrationsTab(): void {
    const slice = this.currentSlice!;
    const sort = this.clientSort;
    const clients = [...slice.integrationClients || []].sort((a, b) => sort === 'failures' ? b.failures - a.failures :
      sort === 'rate' ? a.successRate - b.successRate : b.requests - a.requests);
    const channels = slice.distributions.channels;
    if (this.layout === 'classic') {
      this.renderBars('classicIntegrationDestinations', slice.breakdowns.migration_destination || [], undefined, 'var(--active)');
      this.renderBars('classicIntegrationProviders', slice.breakdowns.migration_provider || [], undefined, 'var(--visit)');
    }
    this.metricCards('integrationKpis', [
      { label: '有请求的接入端', value: fmt(clients.length), note: '按渠道及客户端区分' },
      { label: '插件解析请求', value: fmt(countNamed(channels, 'plugin')), note: '业务调用，不是活跃人数' },
      { label: 'API 解析请求', value: fmt(countNamed(channels, 'api')), note: '不算入日活' },
      ...(this.layout === 'classic' ? [{ label: '跨播放器跳转', value: fmt(slice.overview.migration_handoff), note: '仅计唤起或交接动作' }] : []),
    ]);
    const body = document.getElementById('integrationClientRows')!;
    const panel = document.getElementById('clientDrilldownPanel')!;
    const id = (client: (typeof clients)[number]) => JSON.stringify([client.clientId, client.channel]);
    const selected = clients.find((client) => id(client) === this.selectedIntegrationClient);
    panel.hidden = !selected;
    const show = Boolean(this.comparePeriods && slice.comparison);
    body.innerHTML = clients.length ? clients.map((client) => {
      const key = id(client);
      const lowSample = client.requests < LOW_SAMPLE;
      return `<tr${selected && key === id(selected) ? ' class="item-selected"' : ''}>
        <td data-label="客户端"><strong>${esc(formatHumanLabel(client.clientId))}</strong></td>
        <td data-label="渠道">${esc(formatHumanLabel(client.channel))}</td>
        <td data-label="解析请求">${fmt(client.requests)}</td>
        <td data-label="成功率">${client.successRate <= 100 ? pct(client.successRate) : '待核对'}${lowSample ? ' <small class="muted">低样本</small>' : ''}</td>
        <td data-label="失败">${fmt(client.failures)}</td>
        <td data-label="对比上期">${show ? esc(client.requestDeltaText) : '—'}</td>
        <td><button class="mini client-detail" type="button" data-key="${esc(key)}" aria-expanded="${key === this.selectedIntegrationClient}">查看环境</button></td>
      </tr>`;
    }).join('') : '<tr><td colspan="7" class="muted">所选范围内没有客户端解析记录</td></tr>';
    body.querySelectorAll<HTMLButtonElement>('.client-detail').forEach((button) => {
      button.onclick = () => {
        this.selectedIntegrationClient = button.dataset.key === this.selectedIntegrationClient ? '' : button.dataset.key || '';
        this.renderIntegrationsTab();
        const key = this.selectedIntegrationClient;
        if (key) {
          document.getElementById('diagnoseClient')?.focus({ preventScroll: true });
          panel.scrollIntoView({ block: 'nearest' });
        }
      };
    });
    if (selected) {
      document.getElementById('clientDrilldownLabel')!.textContent =
        formatHumanLabel(selected.clientId) + ' · ' + formatHumanLabel(selected.channel);
      this.renderBars('clientVersionBars', selected.versionDistribution, undefined, 'var(--volume)');
      this.renderBars('clientHostBars', selected.hostDistribution, undefined, 'var(--volume)');
      document.getElementById('diagnoseClient')!.onclick = () =>
        this.drillTo('reliability', { client: selected.clientId, channel: selected.channel });
    }
  }


  private renderDauTab(): void {
    const slice = this.currentSlice!;
    const d = slice.dau;
    const single = d.singleDay;
    const compareSelect = document.getElementById('dauCompareSelect') as HTMLSelectElement;
    const siteDay = slice.generatedAt?.slice(0, 10) || this.isoDayOffset(0);
    const observed = new Set(slice.recordedDays);
    const geoActive = Boolean(slice.filters.country || slice.filters.region);
    const availableHours = new Set((geoActive ? [] : this.snapshot?.hourlyCore || []).filter((row) =>
      ((row.metric === 'active_user' && (row.channel === 'cli' || row.channel === 'plugin')) ||
        (row.metric === 'visitor_unique' && row.channel === 'web')) &&
      (!slice.filters.channel || row.channel === slice.filters.channel) &&
      (!slice.filters.client || row.client_id === slice.filters.client),
    ).map((row) => row.date));
    const chooseCompare = normalizeDauCompareMode(this.dauCompareMode, d.isSingleDay);
    const options = d.isSingleDay ? [
      ['auto', '前一天'], ['seven_day_baseline', '近 7 日同期'], ['none', '不对比'],
    ] : [['auto', '上一等长周期'], ['none', '不对比']];
    compareSelect.replaceChildren(...options.map(([key, name]) => new Option(name, key)));
    compareSelect.value = options.some((x) => x[0] === chooseCompare) ? chooseCompare : 'auto';
    compareSelect.onchange = () => {
      this.dauCompareMode = compareSelect.value as DauCompareMode;
      this.renderDauTab();
      compareSelect.focus({ preventScroll: true });
    };

    const requestedCompare = compareSelect.value !== 'none';
    const chan = slice.filters.channel;
    const subtotal = (day: (typeof d.series)[number]) =>
      chan === 'web' ? !day.webUncollected : chan === 'plugin' ? !day.pluginUncollected :
        chan === 'cli' ? !day.cliUncollected : !(day.webUncollected && day.pluginUncollected && day.cliUncollected);
    const collected = d.series.filter((day) => observed.has(day.date) && subtotal(day));
    const complete = collected.filter((day) => day.date < siteDay);
    const latest = complete[complete.length - 1];
    const mean = complete.length ? complete.reduce((total, row) => total + row.total, 0) / complete.length : null;
    const top = complete.reduce<typeof latest | undefined>((p, row) => !p || row.total > p.total ? row : p, undefined);
    const baselineDays = single ? Array.from({ length: 7 }, (_, index) => this.shiftDateStr(single.targetDate, -1 - index)) : [];
    const baseline = compareSelect.value === 'seven_day_baseline';
    const hasHours = Boolean(single && availableHours.has(single.targetDate));
    const comparable = Boolean(requestedCompare && d.comparison?.comparable && (
      single ? observed.has(single.targetDate) &&
        (single.isToday ? hasHours && d.comparison.hasFullHour : observed.has(single.targetDate)) &&
        (baseline ? baselineDays.every((date) => availableHours.has(date)) :
          single.isToday ? availableHours.has(single.comparisonDate) : observed.has(single.comparisonDate))
      : Boolean(slice.comparison && complete.length === d.multiDay?.fullDayCount)
    ));
    const comparativeCount = comparable ? (baseline ? d.comparison?.baselineCount : d.comparison?.comparisonCount) : undefined;
    const currentCount = single ? d.comparison?.targetCount ?? d.today.total : mean;
    const hourly = single ? single.targetCumulative : [];
    const activeTitle = single ? single.isToday ? '今日已记录的活跃' : '当日活跃' : '日均活跃';
    const cutoff = single && comparable && single.isToday && d.comparison?.effectiveHour != null ?
      `截至 UTC ${String(d.comparison.effectiveHour + 1).padStart(2, '0')}:00` : '';
    this.metricCards('dauKpis', [
      { label: activeTitle, value: single ? (observed.has(single.targetDate) ? fmt(d.today.total) : '—') : mean == null ? '—' : fmt(Math.round(mean)),
        note: single ? 'Web / 插件 / CLI · 人次' : complete.length + ' 个有记录的完整日' },
      { label: single ? '同期变化' : '较上期日均', value: currentCount != null && comparativeCount != null ? countDelta(currentCount, comparativeCount) : '—',
        note: comparativeCount != null ? (cutoff || (baseline ? '近 7 日同期基准 ' : '基准人次 ') + fmt(comparativeCount)) : '无可比数据或未启用' },
      { label: single ? '首次活跃最多的小时' : '最近一个完整日',
        value: single ? hasHours && single.peakHour ? String(single.peakHour.hour).padStart(2, '0') + ':00' : '—' :
          latest ? fmt(latest.total) : '—',
        note: single ? hasHours && single.peakHour ? fmt(single.peakHour.count) + ' 人次 · UTC' : '没有小时记录' : latest?.date || '没有完整日' },
      ...(!single ? [{ label: '区间单日峰值', value: top ? fmt(top.total) : '—', note: top?.date || '没有完整日' }] : []),
    ]);
    const plot = document.getElementById('dauTrend')!;
    let points: PlotPoint[];
    if (single) {
      points = hasHours ? hourly.map((point) => ({
        label: String(point.hour).padStart(2, '0') + ':00',
        value: point.targetTotal,
        previous: comparable && (baseline || availableHours.has(single.comparisonDate)) &&
          (!single.isToday || point.hour <= (d.comparison?.effectiveHour ?? -1)) ?
          (baseline ? point.baselineTotal ?? null : point.comparisonTotal) : null,
        note: point.isFuture ? '快照之后，尚未采集' : undefined,
      })) : [];
    } else {
      const previous = d.multiDay?.previousPeriodSeries || [];
      points = d.series.map((day, i) => ({
        label: day.date, axis: day.date.slice(5), date: day.date,
        value: observed.has(day.date) && subtotal(day) ? day.total : null,
        secondary: observed.has(day.date) && day.date < siteDay &&
          Array.from({ length: 7 }, (_, offset) => this.shiftDateStr(day.date, -offset)).every((date) => observed.has(date))
          ? day.ma7 ?? null : null,
        previous: comparable ? previous[i]?.total ?? null : null,
        note: day.date === siteDay ? '快照中的当日数据尚未完整' : undefined,
      }));
    }
    const classic = this.layout === 'classic';
    const channels = classic && this.choice.classicDauChannels === 'on'
      ? (['web', 'plugin', 'cli'] as const).filter((name) => !chan || chan === name).map((name) => ({
        color: name, label: channelLabel(name),
        values: single ? (hasHours ? hourly.map((point) => name === 'web' ? point.targetWeb : name === 'plugin' ? point.targetPlugin : point.targetCli) : []) :
          d.series.map((point) => {
            const uncollected = name === 'web' ? point.webUncollected : name === 'plugin' ? point.pluginUncollected : point.cliUncollected;
            return uncollected || !observed.has(point.date) ? null : point[name];
          }),
      })).filter((s) => s.values.some((v) => v != null)) : [];
    this.syncChoice('classicDauChannels');
    renderPlot(plot, points, {
      lines: classic, color: 'active', series: channels,
      label: single ? '单日累计活跃' : '每日活跃趋势', primary: single ? '累计活跃人次' : '每日活跃人次',
      secondary: points.some((p) => p.secondary != null) ? '7 日均线' : undefined,
      previous: points.some((p) => p.previous != null) ? (baseline ? '7 日同期基准' : single ? '前一日同期' : '上期') : undefined,
      onDay: single ? undefined : (day) => this.drillTo('dau', { channel: chan, client: slice.filters.client,
        country: slice.filters.country, region: slice.filters.region }, day),
    });

    const scope = document.getElementById('dauScopeBanner')!;
    const coverageNotes = d.coverage ?
      `采集起始：Web ${d.coverage.web.earliestDate || '未采集'} · 插件 ${d.coverage.plugin.earliestDate || '未采集'} · CLI ${d.coverage.cli.earliestDate || '未采集'}。` : '';
    scope.textContent = (geoActive ? '地区维度只有日汇总，不展示小时。' :
      requestedCompare && !comparable ? (d.comparison?.incomparableReason || '缺少可比较的完整同期记录。') : '') + ' ' + coverageNotes;
    const totals = single ? d.today : d.windowTotals;
    const composition = [
      { name: 'web', count: totals.web }, { name: 'plugin', count: totals.plugin }, { name: 'cli', count: totals.cli },
    ].filter((item) => item.count > 0);
    this.renderComposition('dauComposition', composition, '活跃人次');
    renderPlot(document.getElementById('dauHourPlot')!, hasHours ?
      (single?.hourlyIncrements || []).map((hour) => ({
        label: String(hour.hour).padStart(2, '0') + ':00', value: hour.isFuture ? null : hour.total,
      })) : [], { label: '首次活跃时段', primary: '此小时首次活跃', color: 'active' });
    if (!single) {
      document.getElementById('dauHourPlot')!.innerHTML = '<div class="viz-empty">在趋势上点选一天，可查看该日首次活跃时段。</div>';
    }

    const list = document.getElementById('dauClientRows')!;
    document.getElementById('dauColLabel')!.textContent = single ? '当日活跃' : '累计活跃';
    document.getElementById('dauCompareCol')!.textContent = single ? '前一期' : '上期日均';
    const clients = d.clients.filter((x) => Boolean(single ? x.today || x.yesterday : x.total));
    list.innerHTML = clients.length ? clients.map((client) =>
      `<tr>
        <td data-label="接入端"><strong>${esc(formatHumanLabel(client.client))}</strong></td>
        <td data-label="渠道">${esc(formatHumanLabel(client.channel))}</td>
        <td data-label="${single ? '当日活跃' : '累计活跃'}">${fmt(single ? client.today : client.total)}</td>
        <td data-label="${single ? '前一期' : '上期日均'}">${comparable && !baseline ? fmt(single ? client.comparisonCount : client.previousPeriodDailyAvg) : '—'}</td>
        <td data-label="人次占比">${totals.total > 0 ? pct((single ? client.today : client.total) / totals.total * 100) : '—'}</td>
        <td><button class="mini btn-drill-client" type="button" data-client="${esc(client.client)}" data-channel="${esc(client.channel)}">仅看该端</button></td>
      </tr>`).join('') : '<tr><td colspan="6" class="muted">当前区间没有接入端活跃记录</td></tr>';
    list.querySelectorAll<HTMLButtonElement>('.btn-drill-client').forEach((btn) => {
      btn.onclick = () => this.drillTo('dau', {
        channel: btn.dataset.channel, client: btn.dataset.client,
        country: slice.filters.country, region: slice.filters.region,
      });
    });
    const region = this.container.querySelector<HTMLButtonElement>('[data-choice="dauGeo"] button[data-key="region"]')!;
    const noProvince = Boolean(slice.filters.country && slice.filters.country !== 'CN');
    region.disabled = noProvince;
    if (noProvince) this.choice.dauGeo = 'country';
    const geoKind = this.choice.dauGeo === 'region' || slice.filters.region ? 'region' : 'country';
    this.renderGeo('dauGeoBars', geoKind === 'region' ? d.regions : d.countries, geoKind, 'bar', '活跃人次', 'var(--active)');
    this.syncChoice('dauGeo');
  }

  private renderComposition(id: string, items: CountItem[], unit: string, label: (name: string) => string = formatHumanLabel): void {
    const host = document.getElementById(id)!;
    const entries = items.filter((row) => row.count > 0);
    const total = entries.reduce((acc, row) => acc + row.count, 0);
    if (!total) {
      host.innerHTML = '<div class="insights-empty">当前范围无记录</div>';
      return;
    }
    const tones = ['var(--volume)', 'var(--chart-alt)', 'var(--fail)', 'var(--w)'];
    host.innerHTML = `<div class="composition" aria-hidden="true">${entries.map((row, i) =>
      `<i style="width:${row.count / total * 100}%;background:${tones[i % tones.length]}"></i>`).join('')}</div>
      <div class="composition-key">${entries.map((row, i) =>
        `<span><i class="b-dot" style="background:${tones[i % tones.length]}"></i><strong>${esc(label(row.name))}</strong>
          <span>${fmt(row.count)} ${esc(unit)} · ${pct(row.count / total * 100)}</span></span>`).join('')}</div>`;
  }

  private renderFeedbackView(): void {
    if (!this.snapshot) return;
    const params = this.getFilterParams('feedback');
    const query = {
      ...params, status: this.currentFbStatus, error_code: this.currentFbErrorCode,
      sort_by: this.currentFbSort, limit: PAGE_SIZE,
    };
    let fbSlice = buildFeedbackSlice(this.snapshot, { ...query, offset: this.feedbackOffset });
    if (this.feedbackOffset >= fbSlice.total && this.feedbackOffset > 0) {
      this.feedbackOffset = Math.max(0, Math.floor((fbSlice.total - 1) / PAGE_SIZE) * PAGE_SIZE);
      fbSlice = buildFeedbackSlice(this.snapshot, { ...query, offset: this.feedbackOffset });
    }
    this.renderPager('feedbackPager', fbSlice.total, this.feedbackOffset, (offset) => {
      this.feedbackOffset = offset;
      this.renderFeedbackView();
    });
    this.container.querySelectorAll<HTMLButtonElement>('.fb-tab').forEach((btn) => {
      const active = btn.dataset.fbStatus === this.currentFbStatus;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    const pendingCountEl = document.getElementById('fbCountPending');
    const allCountEl = document.getElementById('fbCountAll');
    const resolvedCountEl = document.getElementById('fbCountResolved');
    const ignoredCountEl = document.getElementById('fbCountIgnored');

    if (pendingCountEl) pendingCountEl.textContent = String(fbSlice.counts.pending);
    if (allCountEl) allCountEl.textContent = String(fbSlice.counts.all);
    if (resolvedCountEl) resolvedCountEl.textContent = String(fbSlice.counts.resolved);
    if (ignoredCountEl) ignoredCountEl.textContent = String(fbSlice.counts.ignored);

    this.metricCards('feedbackKpis', [
      { label: '区间待处理', value: fmt(fbSlice.counts.pending), note: '最近上报在所选范围' },
      { label: '反馈上报次数', value: fmt(fbSlice.stats?.totalReports), note: '匹配日期和地区的记录累计' },
      { label: '独立失败链接', value: fmt(fbSlice.stats?.uniqueUrls), note: '匹配日期和地区的去重链接' },
    ]);

    const priority = document.getElementById('feedbackPriority')!;
    const topPlatform = fbSlice.stats?.topPlatform;
    const topError = fbSlice.stats?.topErrorCode;
    priority.innerHTML = (topPlatform && topPlatform !== '—' && !params.platform ?
      `<button type="button" class="mini" data-fb-priority="platform">最多反馈：${esc(formatHumanLabel(topPlatform))} →</button>` : '') +
      (topError && topError !== '—' && !this.currentFbErrorCode ?
      `<button type="button" class="mini" data-fb-priority="error">高频错误：${esc(formatHumanLabel(topError))} →</button>` : '');
    priority.querySelectorAll<HTMLButtonElement>('button').forEach((button) => {
      button.onclick = () => {
        if (button.dataset.fbPriority === 'platform') {
          this.selectDimension('platform', topPlatform || '');
          this.applyFilters();
        } else {
          this.currentFbErrorCode = topError || '';
          this.feedbackOffset = 0;
          this.renderFeedbackView();
        }
      };
    });

    // Populate error code dropdown
    const errSelect = document.getElementById('feedbackErrorCode') as HTMLSelectElement;
    if (errSelect && fbSlice.availableErrorCodes) {
      const oldVal = this.currentFbErrorCode;
      errSelect.innerHTML = `<option value="">全部错误分类</option>` +
        fbSlice.availableErrorCodes
          .map((c) => `<option value="${esc(c.name)}" ${c.name === oldVal ? 'selected' : ''}>${esc(c.name)} (${c.count} 条)</option>`)
          .join('');
    }

    const sortSelect = document.getElementById('feedbackSort') as HTMLSelectElement;
    if (sortSelect) {
      sortSelect.value = this.currentFbSort;
    }

    const tbody = document.getElementById('feedbackRows');
    if (!tbody) return;

    if (fbSlice.entries.length === 0) {
      tbody.innerHTML = '<tr><td colspan="9" style="text-align:center;padding:24px;color:var(--m)">当前分类无反馈记录</td></tr>';
      return;
    }

    tbody.innerHTML = fbSlice.entries
      .map((x: FeedbackRow) => {
        let stCls = 'pending';
        let stTxt = '待处理';
        if (x.status === 'resolved') {
          stCls = 'resolved';
          stTxt = '已修复';
        } else if (x.status === 'ignored') {
          stCls = 'ignored';
          stTxt = '已忽略';
        }

        const geoParts: string[] = [];
        if (x.country && x.country !== 'UNKNOWN') geoParts.push(formatHumanLabel(x.country));
        if (x.region && x.region !== 'UNKNOWN') geoParts.push(formatHumanLabel(x.region));
        if (x.city && x.city !== 'UNKNOWN') geoParts.push(String(x.city));
        const geoStr = geoParts.length ? geoParts.join(' · ') : '—';

        let actions = '';
        if (x.status === 'pending') {
          actions = `
            <button class="btn-sm ok status-btn" data-id="${esc(x.id)}" data-status="resolved">标记已修复</button>
            <button class="btn-sm status-btn" data-id="${esc(x.id)}" data-status="ignored" style="margin-left:4px">忽略</button>
          `;
        } else if (x.status === 'resolved') {
          actions = `<button class="btn-sm status-btn" data-id="${esc(x.id)}" data-status="pending">重置为待处理</button>`;
        } else {
          actions = `
            <button class="btn-sm ok status-btn" data-id="${esc(x.id)}" data-status="resolved">标记已修复</button>
            <button class="btn-sm status-btn" data-id="${esc(x.id)}" data-status="pending" style="margin-left:4px">重置</button>
          `;
        }

        const targetUrl = x.source_url || (x as { url?: string }).url || '';
        const safeUrl = safeHttpUrl(targetUrl);
        const urlCellHtml = safeUrl
          ? `<a href="${esc(safeUrl)}" target="_blank" rel="noopener noreferrer" class="url-cell" title="${esc(targetUrl)}">${esc(targetUrl)}</a>`
          : `<span class="url-cell" title="${esc(targetUrl)}">${esc(targetUrl)}</span>`;
        return `
          <tr>
            <td data-label="记录" style="font-family:var(--mono)">#${esc(x.id)}</td>
            <td data-label="目标平台"><span style="font-weight:600;color:${getBrandColor(x.platform || 'unknown')}">${esc(formatHumanLabel(x.platform || 'unknown'))}</span></td>
            <td>
              <div style="display:flex;align-items:center;gap:6px">
                ${urlCellHtml}
                <button class="btn-sm cp-btn" data-url="${esc(targetUrl)}" style="font-size:10px;padding:1px 5px">复制</button>
              </div>
            </td>
            <td data-label="错误分类"><span class="badge" style="background:var(--l);font-family:var(--mono)">${esc(x.error_code || '—')}</span></td>
            <td data-label="上报地域" style="font-size:11px;color:var(--m)"><span title="${esc(geoStr)}">${esc(geoStr)}</span></td>
            <td data-label="上报次数" style="text-align:center;font-weight:700;font-family:var(--mono)">${fmt(x.report_count)}</td>
            <td data-label="最近上报 · UTC" class="muted" style="font-size:11px">${esc(String(x.last_reported_at || x.first_reported_at || '').replace('T', ' ').slice(0, 19))}</td>
            <td data-label="处理状态"><span class="badge ${stCls}">${stTxt}</span></td>
            <td style="text-align:right;white-space:nowrap">${actions}</td>
          </tr>
        `;
      })
      .join('');

    // Bind Feedback Status Update Actions
    tbody.querySelectorAll('.status-btn').forEach((btn) => {
      (btn as HTMLButtonElement).onclick = async () => {
        const id = Number((btn as HTMLElement).dataset.id);
        const status = (btn as HTMLElement).dataset.status || 'pending';
        if (!this.token) return;

        const statusLabel = status === 'resolved' ? '已修复' : status === 'ignored' ? '已忽略' : '待处理';
        if (
          typeof window !== 'undefined' &&
          typeof window.confirm === 'function' &&
          !window.confirm(`确认将反馈 #${id} 的状态修改为「${statusLabel}」吗？`)
        ) {
          return;
        }

        const token = this.token;
        const rowButtons = btn.closest('tr')?.querySelectorAll<HTMLButtonElement>('.status-btn');
        rowButtons?.forEach((button) => { button.disabled = true; });
        const origText = btn.textContent;
        btn.textContent = '同步中…';

        try {
          await updateFeedbackStatus(token, id, status);
          if (this.token !== token || !this.snapshot) return;
          const target = this.snapshot.feedback.find((row) => row.id === id);
          if (target) {
            target.status = status as 'pending' | 'resolved' | 'ignored';
            target.resolved_at = status === 'resolved' ? new Date().toISOString() : null;
          }
          this.sliceSnapshot = null;
          this.updatePendingBadge();
          this.notice(`反馈 #${id} 已标记为「${statusLabel}」。`, 'success');
          if (this.currentPage === 'feedback') this.renderFeedbackView();
          else this.applyFilters();
        } catch (err) {
          if (this.token === token && !this.handleAuthError(err)) this.notice('更新反馈失败：' + (err as Error).message);
        } finally {
          btn.textContent = origText;
          rowButtons?.forEach((button) => { button.disabled = false; });
        }
      };
    });

    // Copy URL
    tbody.querySelectorAll('.cp-btn').forEach((btn) => {
      (btn as HTMLElement).onclick = () => {
        const url = (btn as HTMLElement).dataset.url || '';
        if (!navigator.clipboard || !url) {
          this.notice('当前无法访问剪贴板，可从链接单元格手动复制。');
          return;
        }
        navigator.clipboard.writeText(url).then(() => {
          const o = btn.textContent;
          btn.textContent = '已复制';
          setTimeout(() => { btn.textContent = o; }, 1200);
        }).catch(() => this.notice('未能写入剪贴板，可从链接单元格手动复制。'));
      };
    });
  }


  private renderPager(id: string, total: number, offset: number, onPage: (offset: number) => void): void {
    const el = document.getElementById(id)!;
    el.innerHTML = `<span role="status">${total ? `${fmt(offset + 1)}–${fmt(Math.min(offset + PAGE_SIZE, total))} / ${fmt(total)} 条快照记录` : '0 条记录'}</span>
      <div><button type="button" class="mini" data-dir="prev" ${offset <= 0 ? 'disabled' : ''}>上一页</button>
      <button type="button" class="mini" data-dir="next" ${offset + PAGE_SIZE >= total ? 'disabled' : ''}>下一页</button></div>`;
    el.querySelectorAll<HTMLButtonElement>('button').forEach((btn) => {
      btn.onclick = () => {
        const dir = btn.dataset.dir;
        onPage(offset + (dir === 'next' ? PAGE_SIZE : -PAGE_SIZE));
        el.querySelector<HTMLButtonElement>(`[data-dir="${dir}"]:not([disabled])`)?.focus();
      };
    });
  }

  private renderSecurityView(): void {
    const snapshot = this.snapshot!;
    const slice = this.currentSlice!;
    const params = this.getFilterParams('security');
    const scope = buildQuarantineSlice(snapshot, { ...params, limit: PAGE_SIZE, offset: this.quarantineOffset });
    const select = document.getElementById('quarantineReason') as HTMLSelectElement;
    if (!(scope.reasons || []).some((r) => r.name === this.quarantineReason)) this.quarantineReason = '';
    select.replaceChildren(new Option('全部原因', ''), ...(scope.reasons || []).map((r) => new Option(formatHumanLabel(r.name), r.name)));
    select.value = this.quarantineReason;
    let q = this.quarantineReason ? buildQuarantineSlice(snapshot, {
      ...params, reason: this.quarantineReason, limit: PAGE_SIZE, offset: this.quarantineOffset,
    }) : scope;
    if (this.quarantineOffset >= q.totalRecords && this.quarantineOffset > 0) {
      this.quarantineOffset = Math.max(0, Math.floor((q.totalRecords - 1) / PAGE_SIZE) * PAGE_SIZE);
      q = buildQuarantineSlice(snapshot, { ...params, reason: this.quarantineReason, limit: PAGE_SIZE, offset: this.quarantineOffset });
    }
    this.renderPager('quarantinePager', q.totalRecords, this.quarantineOffset, (offset) => {
      this.quarantineOffset = offset;
      this.renderSecurityView();
    });

    const hasGeo = Boolean(params.country || params.region);
    this.metricCards('securityKpis', [
      { label: '429 限流', value: fmt(slice.overview.rate_limited), note: hasGeo ? '仅该地区有记录的限流事件' : '所有有记录的限流端点' },
      { label: '隔离事件次数', value: fmt(q.totalEvents), note: '相同记录可汇总多次拦截' },
      { label: '隔离记录条数', value: fmt(q.totalRecords), note: '当前快照中的记录' },
    ]);
    const banner = document.getElementById('securityScope')!;
    banner.hidden = !hasGeo;
    banner.textContent = '地域筛选影响隔离记录与限流计数。下面的 429 端点排行不按地区筛选。';
    document.getElementById('quarantineCountBadge')!.textContent = `${fmt(q.totalRecords)} 条记录 · ${fmt(q.totalEvents)} 次隔离事件`;
    if (this.layout === 'classic') {
      this.renderBars('quarantinePlot', (q.timeseries || []).map((item) => ({ name: item.date, count: item.events })),
        undefined, 'var(--security)', (date) => date);
    } else {
      renderPlot(document.getElementById('quarantinePlot')!, securityPoints(q.timeseries || [], { from: params.from || '', to: params.to || '' }),
        { label: '隔离事件时序', primary: '隔离事件次数', color: 'security' });
    }
    this.renderBars('quarantineSummary', scope.reasons || [], undefined, 'var(--fail)');
    this.renderBars('rateBars', slice.breakdowns.rate_limit_endpoint || [], undefined, 'var(--volume)');

    const list = document.getElementById('quarantineRows')!;
    list.innerHTML = q.quarantine.length ? q.quarantine.map((row: QuarantineRow) => {
      const geo = [row.country, row.region, row.city]
        .filter((v): v is string => Boolean(v && v !== 'UNKNOWN'))
        .map(formatHumanLabel).join(' · ') || '—';
      const device = row.client_info || row.user_agent || '—';
      return `<tr>
        <td data-label="时间 · UTC">${esc(String(row.incident_date).replace('T', ' ').slice(0, 19))}</td>
        <td data-label="原因">${esc(formatHumanLabel(row.reason))}</td>
        <td data-label="来源地区">${esc(geo)}</td>
        <td data-label="客户端" class="clip-record" title="${esc(device)}">${esc(device)}</td>
        <td data-label="目标平台或端点">${esc(formatHumanLabel(row.platform || row.endpoint || '—'))}</td>
        <td data-label="次数">${fmt(row.count)}</td>
        <td><button class="mini view-forensic-btn" type="button" data-id="${esc(row.id)}">查看明细</button></td>
      </tr>`;
    }).join('') : '<tr><td colspan="7" class="muted">当前筛选范围内无隔离记录</td></tr>';
    list.querySelectorAll<HTMLButtonElement>('.view-forensic-btn').forEach((btn) => {
      btn.onclick = () => {
        const row = q.quarantine.find((record) => Number(btn.dataset.id) === record.id);
        if (row) this.openForensicModal(row);
      };
    });
  }

  private openForensicModal(row: QuarantineRow): void {
    const modal = document.getElementById('forensicModal') as HTMLDialogElement | null;
    const content = document.getElementById('forensicContent');
    if (!modal || !content) return;

    let details = row.details_json || row.forensic_details;
    if (details) {
      try {
        const parsed = JSON.parse(details);
        details = JSON.stringify(parsed, null, 2);
      } catch {
        // Keep raw text
      }
    } else {
      details = JSON.stringify(row, null, 2);
    }

    content.textContent = details;
    modal.showModal();
  }
}
