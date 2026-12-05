import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ModeId } from './game/engine';
import { RosterEntry, RuntimeSettings } from './game/controller';
import { makeT } from './i18n';
import { Settings, loadSettings, saveSettings } from './settings';
import { setAudioLevels, startMusic, unlockAudio } from './audio';
import { Menu, Queue } from './components/Menu';
import { HelpDialog, SettingsDialog } from './components/Dialogs';
import TableScreen from './components/Table';

type Screen = 'menu' | 'queue' | 'table';

export default function App() {
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [screen, setScreen] = useState<Screen>('menu');
  const [roster, setRoster] = useState<RosterEntry[] | null>(null);
  const [scores, setScores] = useState<number[]>([0,0,0,0]);
  const [matchNo, setMatchNo] = useState(0);
  const [dialog, setDialog] = useState<null | 'settings' | 'help'>(null);
  const t = useMemo(() => makeT(settings.lang), [settings.lang]);

  // mutable runtime view of settings, read by the match controller at each use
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

  const patch = useCallback((p: Partial<Settings>) => setSettings((s) => ({ ...s, ...p })), []);

  const play = () => {
    if (screen !== 'menu') return; // duplicate entries are ignored
    setScores([0,0,0,0]);
    unlockAudio();
    setScreen('queue');
  };

  return (
    <div onPointerDownCapture={unlockAudio} onKeyDownCapture={unlockAudio} className={`app ${settings.reduceMotion ? 'rm' : ''}`} lang={settings.lang}>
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
          modalOpen={dialog !== null}
          scores={scores}
          onRematch={(updated) => { setScores(updated); setMatchNo((n) => n + 1); }}
          onMenu={() => setScreen('menu')}
          onSettings={() => setDialog('settings')}
          onHelp={() => setDialog('help')}
          onToggleSound={() => patch({ sound: !settings.sound })}
        />
      )}
      {dialog === 'settings' && <SettingsDialog t={t} settings={settings} onChange={patch} onClose={() => setDialog(null)} />}
      {dialog === 'help' && <HelpDialog t={t} onClose={() => setDialog(null)} />}
    </div>
  );
}
