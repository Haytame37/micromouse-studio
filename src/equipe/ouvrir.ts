// Ouvre l'application de simulation de l'équipe (equipe/, construite dans public/equipe/) en plein écran,
// dans un cadre où rien n'est ajouté par-dessus. Échap (dans le Studio ou dans l'application) ramène au Studio.

let current: { close(): void } | null = null;

export const isTeamAppOpen = (): boolean => current !== null;

export function openTeamApp(onClosed?: () => void): void {
  if (current) return;
  const layer = document.createElement('div');
  layer.className = 'equipe-layer';
  const frame = document.createElement('iframe');
  frame.src = 'equipe/index.html';
  frame.title = 'Application de simulation de l’équipe';
  layer.append(frame);

  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    close();
  };
  let frameWin: Window | null = null;
  frame.addEventListener('load', () => {
    try {
      frameWin = frame.contentWindow;
      frameWin?.addEventListener('keydown', onKey, true);
    } catch { /* cadre inaccessible : Échap reste écouté côté Studio */ }
    frame.focus();
  });

  function close(): void {
    if (current !== handle) return;
    current = null;
    window.removeEventListener('keydown', onKey, true);
    try { frameWin?.removeEventListener('keydown', onKey, true); } catch { /* cadre déjà fermé */ }
    layer.remove();
    onClosed?.();
  }
  const handle = { close };
  current = handle;
  window.addEventListener('keydown', onKey, true);
  document.body.append(layer);
  frame.focus();
}

export function closeTeamApp(): void {
  current?.close();
}
