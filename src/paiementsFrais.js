// Paiements -> frais : UNE seule regle pour tous les ecrans qui montrent « Paye » frais par frais
// (fiche eleve, Journal des versements, rapport des dettes, Dashboard, suppression d'un frais).
//
// La Caisse du site enregistre chaque paiement avec facture_uuid (la facture de l'eleve pour ce frais) et ne remplit
// pas fee_uuid. Les anciennes donnees (bureau) portent fee_uuid. Un paiement compte pour UN SEUL frais :
//   1. s'il porte fee_uuid : ce frais ;
//   2. sinon, s'il porte facture_uuid : le frais de cette facture (client_factures.class_fee_uuid), a condition que la
//      facture ne soit pas annulee (meme regle que la Caisse et Comptes clients) ;
//   3. sinon : aucun frais.
// Une ligne de paiement n'est lue qu'une fois : jamais comptee deux fois.
import { lireToutes, lireParLots } from "./lectureArgent.js";

// Colonnes a lire dans client_factures pour cette regle
export const COLONNES_FACTURES_FRAIS = "id, student_uuid, class_fee_uuid, statut";

// factures -> Map(facture.id -> class_fee_uuid), factures annulees ignorees
export function fraisParFacture(factures) {
  const m = new Map();
  for (const f of factures || []) if (f && f.id && f.class_fee_uuid && f.statut !== "annulee") m.set(f.id, f.class_fee_uuid);
  return m;
}

// Le frais auquel un paiement s'applique (ou null)
export function fraisDuPaiement(p, parFacture) {
  if (p.fee_uuid) return p.fee_uuid;
  if (p.facture_uuid && parFacture) return parFacture.get(p.facture_uuid) || null;
  return null;
}

// paiements + factures -> Map("eleve|frais" -> total paye). Les paiements non valides doivent deja etre exclus par la lecture.
export function payeParEleveEtFrais(paiements, factures) {
  const parFacture = fraisParFacture(factures);
  const totaux = new Map();
  for (const p of paiements || []) {
    const fee = fraisDuPaiement(p, parFacture);
    if (!fee) continue;
    const cle = p.student_uuid + "|" + fee;
    totaux.set(cle, (totaux.get(cle) || 0) + (Number(p.montant) || 0));
  }
  return totaux;
}

export function payeDe(totaux, studentId, feeId) {
  return totaux.get(studentId + "|" + feeId) || 0;
}

// Nombre de paiements (de n'importe quel statut) d'un frais de classe : directement (fee_uuid) ou par ses factures.
// Une lecture qui echoue LEVE l'erreur : on ne doit jamais autoriser une suppression sans avoir pu verifier.
export async function compterPaiementsDuFrais(supabase, feeId) {
  const r = await supabase.from("payments").select("id", { count: "exact", head: true }).eq("fee_uuid", feeId);
  if (r.error) throw r.error;
  if ((r.count || 0) > 0) return r.count;
  const factures = await lireToutes(supabase, "client_factures", "id", (q) => q.eq("class_fee_uuid", feeId));
  const ids = (factures || []).map((f) => f.id);
  if (ids.length === 0) return 0;
  const pays = await lireParLots(supabase, "payments", "id", "facture_uuid", ids);
  return pays.length;
}
