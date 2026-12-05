import { cue, unlockAudio } from '../audio';
import { Modal } from './Modal';
import { ActionIcon } from './Art';
import type { Settings } from '../settings';
import type { TFn, TKey } from '../i18n';

export function PhoneDisplayDialog({ t, landscape, rotating, canFullscreen, fullscreenFailed, onLandscape, onContinue }: {
  t: TFn; landscape: boolean; rotating: boolean; canFullscreen: boolean; fullscreenFailed: boolean; onLandscape: () => void; onContinue: () => void;
}) {
  return (
    <Modal label={t('phoneDisplay')} className="phone-display" onClose={onContinue}>
      <h2 className="modal-title">{t('phoneDisplay')}</h2>
      <p>{t(landscape ? 'phoneDisplayWide' : rotating ? 'phoneTurn' : 'phoneDisplayIntro')}</p>
      {fullscreenFailed && <p className="muted" role="status">{t('fullscreenUnavailable')}</p>}
      <div className="modal-actions">
        {!rotating && (canFullscreen || !landscape) && (
          <button type="button" className="btn primary" onClick={onLandscape}>
            {t(canFullscreen ? landscape ? 'fullscreen' : 'phoneRotateFullscreen' : 'phoneRotate')}
          </button>
        )}
        <button type="button" className={rotating || (landscape && !canFullscreen) ? 'btn primary' : 'btn'} onClick={onContinue}>
          {t('phoneContinue')}
        </button>
      </div>
    </Modal>
  );
}

type DisplayControl = { fullscreen: boolean; failed: boolean; toggle: () => void };

export function SettingsDialog({ t, settings, onChange, onClose, display }: { t: TFn; settings: Settings; onChange: (s: Partial<Settings>) => void; onClose: () => void; display?: DisplayControl }) {
  return (
    <Modal label={t('settings')} onClose={onClose} backdropCloses>
      <h2 className="modal-title">{t('settings')}</h2>
      {display && <div className="set-row">
        <button type="button" className="btn" onClick={display.toggle}>{t(display.fullscreen ? 'fullscreenExit' : 'fullscreen')}</button>
        {display.failed && <p className="muted" role="status">{t('fullscreenUnavailable')}</p>}
      </div>}
      <div className="set-row">
        <span id="lang-l" className="set-label">
          {t('language')}
        </span>
        <div role="radiogroup" aria-labelledby="lang-l" className="seg">
          {(['en', 'ru'] as const).map((l) => (
            <button
              key={l}
              type="button"
              role="radio"
              aria-checked={settings.lang === l}
              className={`seg-btn ${settings.lang === l ? 'on' : ''}`}
              onClick={() => onChange({ lang: l })}
              lang={l}
            >
              {l === 'en' ? 'English' : 'Русский'}
            </button>
          ))}
        </div>
      </div>
      <div className="set-row">
        <span id="snd-l" className="set-label">
          {t('sound')}
        </span>
        <button type="button" role="switch" aria-checked={settings.sound} aria-labelledby="snd-l" className={`switch ${settings.sound ? 'on' : ''}`} onClick={() => onChange({ sound: !settings.sound })}>
          <span className="knob" />
          <span className="switch-t">{settings.sound ? t('on') : t('off')}</span>
        </button>
      </div>
      <div className="set-row audio-volume">
        <label htmlFor="effects-volume">{t('effectsVolume')}</label>
        <input id="effects-volume" type="range" min={0} max={100} value={settings.effectsVolume} disabled={!settings.sound}
          onChange={event=>onChange({effectsVolume:Number(event.target.value)})} />
        <output htmlFor="effects-volume">{settings.effectsVolume}%</output>
        <button type="button" className="btn" disabled={!settings.sound || settings.effectsVolume===0}
          onClick={()=>{unlockAudio();cue('play')}}>{t('previewSound')}</button>
      </div>
      <div className="set-row"><span id="music-label" className="set-label">{t('music')}</span>
        <button type="button" role="switch" aria-checked={settings.music} aria-labelledby="music-label" className={settings.music ? 'switch on' : 'switch'} onClick={() => onChange({music:!settings.music})}><span className="knob"/><span className="switch-t">{t(settings.music ? 'on' : 'off')}</span></button>
      </div>
      <div className="set-row audio-volume">
        <label htmlFor="music-volume">{t('musicVolume')}</label>
        <input id="music-volume" type="range" min={0} max={100} value={settings.musicVolume} disabled={!settings.music}
          onChange={event=>onChange({musicVolume:Number(event.target.value)})} />
        <output htmlFor="music-volume">{settings.musicVolume}%</output>
      </div>
      <details className="audio-credits">
        <summary>{t('musicCredits')}</summary>
        <p><a href="https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1600054" target="_blank" rel="noreferrer">Lobby Time</a>
          {' · '}<a href="https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100479" target="_blank" rel="noreferrer">Backed Vibes (clean)</a>
          {' — Kevin MacLeod · '}<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>
        </p>
        <p>{t('musicEdits')}</p>
      </details>
      <div className="set-row pace-row">
        <label className="set-label" htmlFor="match-pace">{t('pace')}</label>
        <select id="match-pace" aria-describedby="pace-note" value={settings.pace}
          onChange={event=>onChange({pace:event.target.value as Settings['pace']})}>
          <option value="calm">{t('paceCalm')}</option>
          <option value="regular">{t('paceRegular')}</option>
          <option value="quick">{t('paceQuick')}</option>
        </select>
        <small id="pace-note">{t('paceNote')}</small>
      </div>
      <div className="set-row">
        <span id="mot-l" className="set-label">
          {t('reduceMotion')}
        </span>
        <button type="button" role="switch" aria-checked={settings.reduceMotion} aria-labelledby="mot-l" className={`switch ${settings.reduceMotion ? 'on' : ''}`} onClick={() => onChange({ reduceMotion: !settings.reduceMotion })}>
          <span className="knob" />
          <span className="switch-t">{settings.reduceMotion ? t('on') : t('off')}</span>
        </button>
      </div>
      <div className="modal-actions">
        <button type="button" className="btn primary" onClick={onClose}>
          {t('close')}
        </button>
      </div>
    </Modal>
  );
}

const SECTIONS = ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8'] as const;

export function HelpDialog({ t, onClose }: { t: TFn; onClose: () => void }) {
  const k = (s: string) => s as TKey;
  return (
    <Modal label={t('howto')} onClose={onClose} className="wide" backdropCloses>
      <h2 className="modal-title">{t('howto')}</h2>
      <div className="help-scroll" tabIndex={0}>
        {SECTIONS.map((s) => (
          <section key={s} className="help-sec">
            <h3>{t(k(`help.${s}.t`))}</h3>
            {s === 's4' ? (
              <ul className="help-actions">
                {(['hold', 'turn', 'pull', 'prism', 'flare', 'eclipse'] as const).map((a) => (
                  <li key={a}>
                    <span className="help-ico">
                      <ActionIcon face={{ hold: 'H', turn: 'T', pull: 'P', prism: '*', flare: '!', eclipse:'E' }[a]} />
                    </span>
                    {t(k(`help.s4.${a}`))}
                  </li>
                ))}
              </ul>
            ) : s === 's6' ? (
              <ul>
                {(['duel', 'partners', 'ffa', 'turbo'] as const).map((m) => (
                  <li key={m}>{t(k(`help.s6.${m}`))}</li>
                ))}
              </ul>
            ) : (
              <p>{t(k(`help.${s}.b`))}</p>
            )}
          </section>
        ))}
        <section className="help-sec"><h3>{t("tableSetup")}</h3><p>{t("houseHelp")}</p></section>
      </div>
      <div className="modal-actions">
        <button type="button" className="btn primary" onClick={onClose}>
          {t('close')}
        </button>
      </div>
    </Modal>
  );
}
