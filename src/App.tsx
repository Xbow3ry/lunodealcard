import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ModeId } from './game/engine';
import { RosterEntry, RuntimeSettings } from './game/controller';
import { makeT } from './i18n';
import { Settings, loadSettings, saveSettings } from './settings';
import { setAudioLevels, startMusic, unlockAudio } from './audio';
import { Menu, Queue } from './components/Menu';
import { HelpDialog, PhoneDisplayDialog, SettingsDialog } from './components/Dialogs';
import TableScreen from './components/Table';

type Screen = 'menu' | 'queue' | 'table';
const PHONE = '(pointer: coarse) and (max-width: 680px), (pointer: coarse) and (max-height: 550px)';
const LANDSCAPE = '(orientation: landscape)';

export default function App() {
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [screen, setScreen] = useState<Screen>('menu');
  const [roster, setRoster] = useState<RosterEntry[] | null>(null);
  const [scores, setScores] = useState<number[]>([0,0,0,0]);
  const [matchNo, setMatchNo] = useState(0);
  const [dialog, setDialog] = useState<null | 'settings' | 'help'>(null);
  const [phone] = useState(() => matchMedia(PHONE).matches);
  const [displayPrompt, setDisplayPrompt] = useState<'choice' | 'rotate' | null>(() => phone ? 'choice' : null);
  const [landscape, setLandscape] = useState(() => matchMedia(LANDSCAPE).matches);
  const [fullscreen, setFullscreen] = useState(() => !!document.fullscreenElement);
  const [fullscreenFailed, setFullscreenFailed] = useState(false);
  const canFullscreen = !!document.fullscreenEnabled && typeof document.documentElement.requestFullscreen === 'function';
  const t = useMemo(() => makeT(settings.lang), [settings.lang]);

  const runtime = useRef<RuntimeSettings>({ reduceMotion: settings.reduceMotion, pace: settings.pace });
  runtime.current.reduceMotion = settings.reduceMotion;
  runtime.current.pace = settings.pace;

  useEffect(() => {
    saveSettings(settings);
    setAudioLevels(settings.sound ? settings.effectsVolume : 0,settings.music ? settings.musicVolume : 0);
    document.documentElement.lang = settings.lang;
    document.title = 'LunoDealCard';
  }, [settings]);

  const musicTrack = screen === 'table' ? 'music' : 'menu';
  useEffect(() => {
    if (settings.music) return startMusic(musicTrack);
  },[musicTrack,settings.music]);

  useEffect(() => {
    const orientation = matchMedia(LANDSCAPE);
    const updateOrientation = () => {
      setLandscape(orientation.matches);
      if (orientation.matches) setDisplayPrompt(current => current === 'rotate' ? null : current);
    };
    const updateFullscreen = () => setFullscreen(!!document.fullscreenElement);
    orientation.addEventListener('change', updateOrientation);
    document.addEventListener('fullscreenchange', updateFullscreen);
    return () => {
      orientation.removeEventListener('change', updateOrientation);
      document.removeEventListener('fullscreenchange', updateFullscreen);
    };
  }, []);

  const toggleFullscreen = async () => {
    setFullscreenFailed(false);
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
      return true;
    } catch {
      setFullscreenFailed(true);
      return false;
    }
  };

  const enterLandscape = async () => {
    if (!landscape) setDisplayPrompt('rotate');
    if (canFullscreen && !fullscreen && !(await toggleFullscreen())) return;
    if (matchMedia(LANDSCAPE).matches) setDisplayPrompt(null);
  };

  const patch = useCallback((p: Partial<Settings>) => setSettings((s) => ({ ...s, ...p })), []);

  const play = () => {
    if (screen !== 'menu') return;
    setScores([0,0,0,0]);
    unlockAudio();
    setScreen('queue');
  };

  return (
    <div onPointerDownCapture={unlockAudio} onKeyDownCapture={unlockAudio} className={`app ${settings.reduceMotion ? 'rm' : ''}`} lang={settings.lang}>
      <div className="game-screen" inert={displayPrompt !== null} aria-hidden={displayPrompt ? true : undefined}>
        {screen === 'menu' && (
          <Menu settings={settings} patch={patch} t={t} mode={settings.mode} onMode={(mode: ModeId) => patch({ mode })} onPlay={play} onSettings={() => setDialog('settings')} onHelp={() => setDialog('help')} />
        )}
        {screen === 'queue' && (
          <Queue
            key={'q' + matchNo}
            t={t}
            mode={settings.mode}
            onCancel={() => setScreen('menu')}
            onReady={(r) => {
              setRoster(r);
              setMatchNo((n) => n + 1);
              setScreen('table');
            }}
          />
        )}
        {screen === 'table' && roster && (
          <TableScreen
            key={matchNo}
            mode={settings.mode}
            roster={roster}
            settings={settings}
            runtime={runtime.current}
            t={t}
            phone={phone}
            modalOpen={dialog !== null}
            scores={scores}
            onRematch={(updated) => { setScores(updated); setMatchNo((n) => n + 1); }}
            onMenu={() => setScreen('menu')}
            onSettings={() => setDialog('settings')}
            onHelp={() => setDialog('help')}
            onToggleSound={() => patch({ sound: !settings.sound })}
          />
        )}
      </div>
      {displayPrompt && (
        <PhoneDisplayDialog t={t} landscape={landscape} rotating={displayPrompt === 'rotate'} canFullscreen={canFullscreen && !fullscreen}
          fullscreenFailed={fullscreenFailed} onLandscape={enterLandscape} onContinue={() => setDisplayPrompt(null)} />
      )}
      {dialog === 'settings' && <SettingsDialog t={t} settings={settings} onChange={patch} onClose={() => setDialog(null)}
        display={phone && canFullscreen ? { fullscreen, failed: fullscreenFailed, toggle: toggleFullscreen } : undefined} />}
      {dialog === 'help' && <HelpDialog t={t} onClose={() => setDialog(null)} />}
    </div>
  );
}
