// Palmares rempli avec les notes de la « Vue d'ensemble » de la Saisie des notes : impression ou telechargement en PDF.
// C'est le meme document que « Documents imprimables > Palmares - vue d'ensemble » (meme PDF, memes colonnes, rang, total, moyenne),
// rempli avec la grille de notes deja affichee a l'ecran (classe, salle et controle choisis dans la Saisie).
// Le format du papier est celui de Documents imprimables : le choix memorise sur cet ordinateur, sinon le reglage de l'ecole (Parametres).
import { creerPalmaresPdf } from "./palmaresPdf.js";
import { resoudre, lireLocal } from "./papier.js";

function urlLogo(settings) {
  if (!settings || !settings.logo) return null;
  if (/^(https?:|data:)/.test(String(settings.logo))) return settings.logo;
  const o = window.location.origin;
  return (o.startsWith("http") ? o : "http://localhost:3001") + "/uploads/" + settings.logo;
}

async function logoIntegre(url) {
  if (!url) return null;
  try {
    const r = await fetch(url);
    if (!r.ok) return url;
    const blob = await r.blob();
    return await new Promise((ok) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = () => ok(url); f.readAsDataURL(blob); });
  } catch (e) { return url; }
}

async function logoPourPdf(url) {
  const du = await logoIntegre(url);
  if (!du || !String(du).startsWith("data:image/")) return null;
  const fmt = /^data:image\/png/.test(du) ? "PNG" : /^data:image\/jpe?g/.test(du) ? "JPEG" : null;
  if (!fmt) return null;
  const dim = await new Promise((ok) => { const i = new Image(); i.onload = () => ok({ w: i.width, h: i.height }); i.onerror = () => ok(null); i.src = du; });
  return dim && dim.w && dim.h ? { data: du, fmt, ratio: dim.w / dim.h } : null;
}

const slug = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "").trim();

// Nom du fichier : Palmares_rempli_7AF_SalleA_ControleI
export function nomFichierPalmares(classe, salle, periode) {
  return ["Palmares_rempli", slug(classe), slug(salle), slug(periode)].filter(Boolean).join("_");
}

/**
 * grille : reponse de /api/saisie/grille ({ matieres, eleves, notes }) ; mode : "print" | "download"
 * Retourne { ok, nomFichier, feuille } ; ok = false si la fenetre d'impression a ete bloquee. Lance une Error si le papier est invalide.
 */
export async function palmaresRempli({ grille, base, classe, salle, annee, periode, settings, mode }) {
  if (!grille || !(grille.matieres || []).length) throw new Error("Aucune matière n'est affectée à cette classe.");
  if (!(grille.eleves || []).length) throw new Error("Aucun élève à afficher.");
  const feuille = resoudre(lireLocal(), settings);
  if (!feuille.ok) throw new Error(feuille.erreur);
  const st = { ...(settings || {}), feuille_dim: feuille };
  const nomFichier = nomFichierPalmares(classe, salle, periode);
  const logo = await logoPourPdf(urlLogo(st));
  const ok = await creerPalmaresPdf({
    type: "ensemble", grille, base: Number(base) || 10, classe, salle: salle || undefined, annee,
    titrePeriode: periode || "", remplir: true, settings: st, logo, nomFichier, mode
  });
  return { ok: !!ok, nomFichier, feuille: feuille.nom };
}
