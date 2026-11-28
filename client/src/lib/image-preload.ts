/**
 * Préchargement d'images (tenues, modèles prêts) : les URLs sont mises en cache
 * navigateur dès l'ouverture de l'écran, pour que rien n'apparaisse avec du délai.
 * Doublons ignorés. Échecs silencieux.
 */
const warmed = new Set<string>();

export function preloadImages(urls: Array<string | null | undefined>): void {
  if (typeof window === "undefined") return;
  for (const raw of urls) {
    const url = String(raw || "").trim();
    if (!url || warmed.has(url)) continue;
    warmed.add(url);
    const img = new Image();
    img.decoding = "async";
    img.src = url;
  }
}
