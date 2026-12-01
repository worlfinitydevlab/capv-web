import { lireTout } from "./classeProposee.js";

// Tri "naturel" des numeros de compte : 1100.2 avant 1100.10 (le tri du serveur, lui, classe 1100.10 avant 1100.2)
export function compareNumero(a, b) {
  const pa = String(a || "").split("."), pb = String(b || "").split(".");
  const n = Math.max(pa.length, pb.length);
  for (let i = 0; i < n; i++) {
    const x = pa[i], y = pb[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const nx = /^\d+$/.test(x), ny = /^\d+$/.test(y);
    const d = (nx && ny) ? (Number(x) - Number(y)) : x.localeCompare(y);
    if (d) return d;
  }
  return 0;
}
export function trierComptes(liste) {
  return (liste || []).slice().sort((x, y) => compareNumero(x.numero, y.numero));
}

// Le serveur ne renvoie jamais plus de 1000 lignes par lecture : toute lecture d'une table qui peut depasser 1000 lignes doit passer par ici.
// colonnes : liste des colonnes (ou "*") ; filtre(q) : ajoute les conditions voulues (eq, is, not, in...) ; l'ordre par id rend les pages stables.
export async function lireToutes(supabase, table, colonnes, filtre) {
  return lireTout((a, b) => {
    let q = supabase.from(table).select(colonnes || "*");
    if (filtre) q = filtre(q);
    return q.order("id").range(a, b);
  });
}

// Solde d'un compte selon son type (actif / charges : debit - credit ; sinon credit - debit)
export function soldeSelonType(type, debit, credit) {
  return ["actif", "charges"].indexOf(type) >= 0 ? (debit - credit) : (credit - debit);
}

export function sansAccentMin(s) {
  return String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}
