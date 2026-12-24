// Startup gate logic (pure, unit-tested in tests/startupGate.test.ts).
//
// Root cause of the blank navy screen on Juragan's phone (24 Dec 2026):
// App.tsx rendered an empty #17123B view while `!fontsLoaded` and
// ignored the error half of useFonts' return value. If font loading
// fails or hangs on a device, fontsLoaded stays false forever and the
// app is a blank screen with no message and no way out. Fonts are a
// progressive enhancement: the app must proceed with system fonts when
// loading errors or takes too long.

/** Max time the font gate may block first paint. */
export const FONT_GATE_TIMEOUT_MS = 4000;

/** Max time Splash may wait on session bootstrap before offering retry. */
export const BOOT_GATE_TIMEOUT_MS = 20000;

export type FontGateState = 'loading' | 'ready' | 'fallback';

export function fontGateState(
  fontsLoaded: boolean,
  fontError: unknown,
  timedOut: boolean,
): FontGateState {
  if (fontsLoaded) return 'ready';
  if (fontError || timedOut) return 'fallback';
  return 'loading';
}

/** True when Splash has waited on bootstrap past the honest limit. */
export function bootTimedOut(bootStatus: string, elapsedMs: number): boolean {
  return bootStatus === 'loading' && elapsedMs >= BOOT_GATE_TIMEOUT_MS;
}
