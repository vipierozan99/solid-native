// Loaded by RN DevTools' page for a Solid Native app (devtools.cjs serves it beside the
// frontend, at /debugger-frontend/solid-native/devtools-page.js). The Components and Profiler
// tabs are React DevTools', which a Solid app has nothing to show in: take them out, as RN's
// own frontend does in a profiling build.
import * as UI from '../ui/legacy/legacy.js';

const HIDDEN = ['react-devtools-components', 'react-devtools-profiler'];

async function hide() {
  const views = UI.ViewManager.ViewManager.instance();
  const panels = await views.resolveLocation('panel');
  for (const id of HIDDEN) {
    const view = views.view(id);
    if (view) panels?.removeView(view);
  }
}

// After the window's tabs exist: resolving the location any earlier would build it early.
const started = Date.now();
const timer = setInterval(() => {
  const ready = UI.InspectorView.InspectorView.maybeGetInspectorViewInstance?.();
  if (!ready && Date.now() - started < 30_000) return;
  clearInterval(timer);
  if (ready) hide().catch((error) => console.warn('Solid Native: could not hide the React DevTools tabs', error));
}, 100);
