import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  AmbientAudioEngine,
  DEFAULT_AMBIENT_STATE,
  type AmbientChannel,
  type AmbientMixerState,
} from '@/lib/ambientAudio';
import { t, type TranslationDict } from '@/lib/i18n';

export type SceneId = 'dusk' | 'starlit' | 'noir';

export const SCENE_IDS: readonly SceneId[] = ['dusk', 'starlit', 'noir'];

const SCENE_STORAGE_KEY = 'pomo_scene_v1';

function readStoredScene(): SceneId {
  try {
    const raw = window.localStorage.getItem(SCENE_STORAGE_KEY);
    if (raw && (SCENE_IDS as readonly string[]).includes(raw)) {
      return raw as SceneId;
    }
  } catch {
    // Ignore storage access failures in restricted environments.
  }
  return 'dusk';
}

export interface SettingsContextValue {
  t: TranslationDict;
  scene: SceneId;
  setScene: (scene: SceneId) => void;
  lightsOut: boolean;
  setLightsOut: (value: boolean) => void;
  toggleLightsOut: () => void;
  ambientEngine: AmbientAudioEngine;
  ambientState: AmbientMixerState;
  setAmbientChannel: (channel: AmbientChannel, level: number) => void;
  setAmbientMasterVolume: (level: number) => void;
  toggleAmbientMuted: () => void;
  now: Date;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [scene, setSceneState] = useState<SceneId>(() => readStoredScene());
  const [lightsOut, setLightsOut] = useState<boolean>(false);
  const [now, setNow] = useState<Date>(() => new Date());
  const [ambientState, setAmbientState] = useState<AmbientMixerState>(() => ({
    ...DEFAULT_AMBIENT_STATE,
  }));

  // Track engine lifecycle so React 19 StrictMode remounts receive a live engine.
  const [ambientEngine, setAmbientEngine] = useState<AmbientAudioEngine>(
    () => new AmbientAudioEngine()
  );
  const disposedRef = useRef<boolean>(false);
  const ambientStateRef = useRef<AmbientMixerState>(ambientState);
  ambientStateRef.current = ambientState;

  useEffect(() => {
    if (disposedRef.current) {
      disposedRef.current = false;
      const fresh = new AmbientAudioEngine();
      const s = ambientStateRef.current;
      fresh.setMasterVolume(s.masterVolume);
      fresh.setMuted(s.muted);
      setAmbientEngine(fresh);
      return;
    }
    return () => {
      disposedRef.current = true;
      ambientEngine.dispose();
    };
  }, [ambientEngine]);

  // Tick local clock every 30s and resync immediately when tab wakes up.
  useEffect(() => {
    const intervalId = window.setInterval(() => {
      setNow(new Date());
    }, 30_000);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        setNow(new Date());
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  // Lock document root to Persian RTL and sync active scene + Lights Out attributes.
  useEffect(() => {
    const root = document.documentElement;
    root.lang = 'fa';
    root.dir = 'rtl';
    root.dataset.scene = scene;
    root.setAttribute('data-lights-out', lightsOut ? 'true' : 'false');
    // Clear boot-script inline background so CSS scene tokens govern runtime switches.
    root.style.backgroundColor = '';
    const themeColorByScene: Record<SceneId, string> = {
      dusk: '#120e10',
      starlit: '#0b0e18',
      noir: '#0a0a0c',
    };
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', themeColorByScene[scene]);
  }, [lightsOut, scene]);

  const setScene = useCallback((next: SceneId) => {
    setSceneState(next);
    try {
      window.localStorage.setItem(SCENE_STORAGE_KEY, next);
    } catch {
      // Ignore storage access failures in restricted environments.
    }
  }, []);

  const toggleLightsOut = useCallback(() => {
    setLightsOut((prev) => !prev);
  }, []);

  const setAmbientChannel = useCallback(
    (channel: AmbientChannel, level: number) => {
      ambientEngine.setChannelLevel(channel, level);
      setAmbientState(ambientEngine.getState());
    },
    [ambientEngine]
  );

  const setAmbientMasterVolume = useCallback(
    (level: number) => {
      ambientEngine.setMasterVolume(level);
      setAmbientState(ambientEngine.getState());
    },
    [ambientEngine]
  );

  const toggleAmbientMuted = useCallback(() => {
    const nextMuted = !ambientEngine.getState().muted;
    ambientEngine.setMuted(nextMuted);
    setAmbientState(ambientEngine.getState());
  }, [ambientEngine]);

  const value = useMemo<SettingsContextValue>(
    () => ({
      t,
      scene,
      setScene,
      lightsOut,
      setLightsOut,
      toggleLightsOut,
      ambientEngine,
      ambientState,
      setAmbientChannel,
      setAmbientMasterVolume,
      toggleAmbientMuted,
      now,
    }),
    [
      scene,
      setScene,
      lightsOut,
      toggleLightsOut,
      ambientEngine,
      ambientState,
      setAmbientChannel,
      setAmbientMasterVolume,
      toggleAmbientMuted,
      now,
    ]
  );

  return (
    <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>
  );
}

export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext);
  if (!ctx) {
    throw new Error('useSettings must be used inside <SettingsProvider>.');
  }
  return ctx;
}
