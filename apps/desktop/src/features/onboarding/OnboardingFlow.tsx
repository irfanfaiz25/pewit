import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Lapwing } from '@/features/mascot/Lapwing';
import { ShortcutField } from '@/features/settings/ShortcutField';
import { displayShortcut } from '@/features/settings/shortcut';
import type { Settings } from '@/features/settings/useSettings';
import { toUiError, type DataApi, type Space } from '@/lib/ipc/data';
import type { PanelMode } from '@/lib/ipc/settings';
import type { Onboarding } from './useOnboarding';

const STEPS = ['panels', 'shortcut', 'space'] as const;
type Step = (typeof STEPS)[number];

interface OnboardingFlowProps {
  settings: Settings;
  onboarding: Onboarding;
  api: DataApi;
  /** Leaves the setup for Settings. */
  onLeave: () => void;
}

/** The panel choices, with what each one means. Without a hardware notch the notch panel is drawn at the top center of the screen. */
function modeOptions(): PanelMode[] {
  return ['auto', 'notch', 'sticky', 'both'];
}

/**
 * The first-run setup in three steps: which panels, the shortcut, the name of the first Space.
 * It changes things with the same calls Settings uses. It can be skipped at any step, and then
 * the defaults stay.
 */
export function OnboardingFlow({ settings, onboarding, api, onLeave }: OnboardingFlowProps) {
  const { t } = useTranslation();
  const [step, setStep] = useState<Step | 'ready'>('panels');
  const [space, setSpace] = useState<Space | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const { panelMode } = settings;

  // The first Space, to be named in the last step.
  useEffect(() => {
    let active = true;
    api
      .spacesList()
      .then((spaces) => {
        const first = spaces[0];
        if (active && first) {
          setSpace(first);
          setName(first.name);
        }
      })
      .catch(() => {
        // The step then only says where to find Spaces.
      });
    return () => {
      active = false;
    };
  }, [api]);

  // Each step starts with its heading in focus, so a keyboard or VoiceOver user is told where they are.
  useEffect(() => heading.current?.focus(), [step]);

  const index = STEPS.indexOf(step as Step);

  const finish = async (saveName: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const wanted = name.trim();
      if (saveName && space && wanted && wanted !== space.name) {
        await api.spacesUpdate(space.id, { name: wanted });
      }
    } catch (failure) {
      setError(
        `errors.${toUiError(failure).code === 'invalid' ? 'invalid.name.empty' : 'unknown'}`,
      );
      setBusy(false);
      return;
    }
    const saved = await onboarding.finish();
    setBusy(false);
    if (!saved) {
      setError('settings.errors.save_failed');
      return;
    }
    setStep('ready');
  };

  const skip = async () => {
    setBusy(true);
    const saved = await onboarding.finish();
    setBusy(false);
    if (saved) onLeave();
    else setError('settings.errors.save_failed');
  };

  const welcome = (
    <header className="flex items-center gap-4">
      {/* The lapwing on the black of the notch, where it will live. */}
      <span
        aria-hidden="true"
        className="bg-notch grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-xl"
      >
        <Lapwing mood="idle" moment={null} loop={null} sweat={false} still size={44} />
      </span>
      <div>
        <h1 className="font-serif text-[24px] leading-7 font-semibold tracking-tight">
          {t('onboarding.welcome')}
        </h1>
        <p className="text-ink-2 text-[13px]">{t('app.tagline')}</p>
      </div>
    </header>
  );

  if (step === 'ready') {
    return (
      <section aria-labelledby="onboarding-title" className="flex flex-col gap-4">
        {welcome}
        <h2
          id="onboarding-title"
          ref={heading}
          tabIndex={-1}
          className="font-serif text-[28px] leading-8 italic outline-none"
        >
          {t('onboarding.ready.title')}
        </h2>
        <p className="text-[14px]">
          {t('onboarding.ready.shortcut', {
            shortcut: settings.shortcut ? displayShortcut(settings.shortcut) : '',
          })}
        </p>
        {panelMode?.restartNeeded && (
          <p className="text-ink-2 text-[13px]">{t('onboarding.ready.restart')}</p>
        )}
        <div className="flex gap-3">
          {panelMode?.restartNeeded && (
            <button
              type="button"
              onClick={() => void onboarding.restart()}
              className="bg-clay text-on-clay h-9 rounded-md px-4 text-[13px] font-semibold"
            >
              {t('onboarding.ready.restartNow')}
            </button>
          )}
          <button
            type="button"
            onClick={onLeave}
            className={`h-9 rounded-md px-4 text-[13px] font-semibold ${
              panelMode?.restartNeeded ? 'text-ink-2 hover:text-ink' : 'bg-clay text-on-clay'
            }`}
          >
            {panelMode?.restartNeeded ? t('onboarding.ready.later') : t('onboarding.ready.start')}
          </button>
        </div>
      </section>
    );
  }

  return (
    <section aria-labelledby="onboarding-title" className="flex flex-col gap-5">
      {welcome}
      <div className="mt-3">
        <p className="text-ink-2 font-mono text-[11px]" aria-live="polite">
          {t('onboarding.step', { current: index + 1, total: STEPS.length })}
        </p>
        <h2
          id="onboarding-title"
          ref={heading}
          tabIndex={-1}
          className="font-serif text-[28px] leading-8 italic outline-none"
        >
          {t(`onboarding.${step}.title`)}
        </h2>
        <p className="text-ink-2 mt-1 text-[13px]">{t(`onboarding.${step}.hint`)}</p>
      </div>

      {step === 'panels' && panelMode && (
        <div
          role="radiogroup"
          aria-label={t('settings.panels.label')}
          className="flex flex-col gap-2"
        >
          {modeOptions().map((mode) => (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={panelMode.mode === mode}
              onClick={() => void settings.setPanelMode(mode)}
              className={`bg-card flex flex-col rounded-lg border px-4 py-2.5 text-left ${
                panelMode.mode === mode ? 'border-clay' : 'border-line'
              }`}
            >
              <span className="text-[14px] font-medium">
                {t(`settings.panels.${mode}`)}
                {mode === 'auto' && (
                  <span className="text-clay-text ml-2 text-[11px]">
                    {t('onboarding.panels.suggested')}
                  </span>
                )}
              </span>
              <span className="text-ink-2 text-[12px]">{t(`onboarding.panels.about.${mode}`)}</span>
            </button>
          ))}
        </div>
      )}

      {step === 'shortcut' && (
        <div className="flex flex-col gap-3">
          <ShortcutField
            shortcut={settings.shortcut}
            label={t('settings.shortcut.label')}
            onChange={settings.setShortcut}
          />
          {settings.shortcutActive === false && (
            <p role="alert" className="text-warning text-[12px]">
              {t('settings.shortcut.inactive')}
            </p>
          )}
          <p className="text-ink-2 text-[12px]">
            {t('onboarding.shortcut.more', {
              capture: settings.captureShortcut ? displayShortcut(settings.captureShortcut) : '',
              note: settings.newNoteShortcut ? displayShortcut(settings.newNoteShortcut) : '',
            })}
          </p>
        </div>
      )}

      {step === 'space' && (
        <div className="flex flex-col gap-2">
          <label htmlFor="onboarding-space" className="text-[13px] font-medium">
            {t('onboarding.space.label')}
          </label>
          <input
            id="onboarding-space"
            value={name}
            maxLength={60}
            disabled={!space}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && name.trim()) void finish(true);
            }}
            className="field bg-raised border-line text-ink h-10 rounded-lg border px-3 text-[14px] outline-none"
          />
          <p className="text-ink-2 text-[12px]">{t('onboarding.space.more')}</p>
        </div>
      )}

      <p role={error ? 'alert' : 'status'} className="text-warning min-h-4 font-mono text-[11px]">
        {error ? t(error) : settings.error ? t(`settings.errors.${settings.error}`) : ''}
      </p>

      <div className="flex items-center justify-between">
        <button
          type="button"
          disabled={busy}
          onClick={() => void skip()}
          className="text-ink-2 hover:text-ink text-[12px] disabled:opacity-50"
        >
          {t('onboarding.skip')}
        </button>
        <div className="flex gap-3">
          {index > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setStep(STEPS[index - 1] ?? 'panels')}
              className="text-ink-2 hover:text-ink h-9 px-3 text-[13px] disabled:opacity-50"
            >
              {t('onboarding.back')}
            </button>
          )}
          {step === 'space' ? (
            <button
              type="button"
              disabled={busy || (space !== null && name.trim() === '')}
              onClick={() => void finish(true)}
              className="bg-clay text-on-clay h-9 rounded-md px-4 text-[13px] font-semibold disabled:opacity-50"
            >
              {t('onboarding.finish')}
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => setStep(STEPS[index + 1] ?? 'space')}
              className="bg-clay text-on-clay h-9 rounded-md px-4 text-[13px] font-semibold disabled:opacity-50"
            >
              {t('onboarding.next')}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
