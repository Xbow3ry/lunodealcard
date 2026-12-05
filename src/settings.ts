import type { Lang } from './i18n';
import { defaultRules, MODE_IDS, ModeId, TableRules } from './game/engine';

export type Pace = 'calm' | 'regular' | 'quick';

export interface Settings extends TableRules {
  series: boolean;
  points: boolean;
  lang: Lang;
  sound: boolean;
  music: boolean;
  effectsVolume: number;
  musicVolume: number;
  reduceMotion: boolean;
  pace: Pace;
  mode: ModeId;
}
const KEY = 'lunodealcard.settings.v1';
const readVolume = (value:unknown, fallback:number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.round(Math.min(100,Math.max(0,value))) : fallback;

export function defaults(): Settings {
  let rm = false;
  try {
    rm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    /* ignore */
  }
  return { ...defaultRules, series: false, challengeFour:true, points:false, lang: 'en', sound: true, music: true, effectsVolume:90, musicVolume:80, pace:'regular', reduceMotion: rm, mode: 'duel' };
}

export function loadSettings(): Settings {
  const d = defaults();
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return d;
    const j = JSON.parse(raw);
    if (!j || typeof j !== 'object' || j.v !== 1) return d;
    return {
      stacking: j.stacking === true,
      drawUntil: j.drawUntil === true,
      series: j.series === true, points: j.points === true && j.series === true, jumpIn:j.jumpIn === true, sevenZero:j.sevenZero === true, challengeFour: j.challengeFour !== false, swaps: j.swaps === true,
      difficulty: ['easy','normal','expert'].includes(j.difficulty) ? j.difficulty : 'normal',
      lang: j.lang === 'ru' || j.lang === 'en' ? j.lang : d.lang,
      music: j.music !== false && ('effectsVolume' in j || j.sound !== false),
      effectsVolume: readVolume(j.effectsVolume,d.effectsVolume),
      musicVolume: readVolume(j.musicVolume,d.musicVolume),
      sound: typeof j.sound === 'boolean' ? j.sound : d.sound,
      reduceMotion: typeof j.reduceMotion === 'boolean' ? j.reduceMotion : d.reduceMotion,
      pace: j.pace === 'calm' || j.pace === 'quick' ? j.pace : d.pace,
      mode: MODE_IDS.includes(j.mode) ? j.mode : d.mode,
    };
  } catch {
    return d;
  }
}

export function saveSettings(s: Settings) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ v: 1, ...s }));
  } catch {
    /* storage unavailable: keep in-memory settings */
  }
}
